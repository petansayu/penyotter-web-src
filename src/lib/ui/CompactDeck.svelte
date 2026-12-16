<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import { profileHref, router, SETTINGS_TITLES } from "../router.svelte";
  import { deck } from "../store/deck.svelte";
  import { jumpDialog } from "../store/jump.svelte";
  import { miniAppsDialog } from "../store/miniApps.svelte";
  import { notifications } from "../store/notifications.svelte";
  import { viewer } from "../store/viewer.svelte";
  import { TEST_RELAY } from "../nostr/testMode";
  import AddColumn from "./AddColumn.svelte";
  import DeckColumn, { COLUMN_ICONS, columnTitle } from "./DeckColumn.svelte";
  import Icon from "./Icon.svelte";
  import RouteView from "./RouteView.svelte";
  import { compactIndexAt, readCompactActive, saveCompactActive } from "../domain/compactDeck";

  /**
   * スマホ（狭い画面）のカラム表示（Web 版だけ。streets の狭い画面の作りを参考にした）。列は 1 枚ずつ画面の幅いっぱいに
   * 横に並べ、左右に払うと隣の列へ吸着して移る（CSS の scroll-snap。指に付いて動き、離すと滑らかに止まる）。下のタブに
   * 列のアイコン（押すとその列へ滑らかに移る。今の列をもう一度押すと一番上へ）・列を足す・その他。隠れた列も描いたままに
   * して、戻ったときに読み直さず、読んでいた位置も残す。設定など列にない画面は、列の上に重ねて出す。
   */

  const route = $derived(router.route);
  const detailOpen = $derived(route.name !== "home");
  const detailTitle = $derived.by(() => {
    switch (route.name) {
      case "profile": return route.pubkey === viewer.pubkey ? "自分のプロフィール" : "プロフィール";
      case "thread": return "投稿";
      case "notifications": return "通知";
      case "search": return "検索";
      case "settings": return route.page ? SETTINGS_TITLES[route.page] : "設定";
      case "mutes": return "ミュート";
      case "badges": return "バッジ";
      case "around": return "前後の投稿";
      case "conversation": return "2 人の会話";
      case "topic": return "話題";
      case "flow": return "たぶんこの流れ";
      case "history": return "一覧の履歴";
      case "bookmarks": return "ブックマーク";
      case "postWatch": return "投稿のお知らせ";
      case "write": return "記事を書く";
      case "lists": return "リスト";
      case "relay": return "リレーの情報";
      case "relaySets": return "リレーセット";
      case "relayFeed": return "リレーのタイムライン";
      case "chat": return "チャット";
      default: return "";
    }
  });

  let strip = $state<HTMLElement>();
  let tabs = $state<HTMLElement>();
  /** 今見ている列の番号。 */
  let active = $state(readCompactActive(viewer.pubkey));
  let adding = $state(false);
  let moreOpen = $state(false);
  /** 指が触れている間は、止まって見えても払っている途中。 */
  let touching = false;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  let placed = false;
  /** タブで選んで滑らかに送っている先。着くまでは、途中の位置で今の列を決めない（指で触れたらやめる）。 */
  let heading: number | null = null;

  // 開いたとき・列の数が変わったときに、選んでいた列へ（開いた直後は動かさずにその場へ）置く
  $effect(() => {
    const count = deck.columns.length;
    const el = strip;
    if (!el || count === 0) return;
    if (active >= count) active = count - 1;
    void tick().then(() => {
      if (placed) return;
      el.scrollLeft = active * el.clientWidth;
      placed = true;
    });
  });

  // 今の列のタブを、下のタブの見える位置へ
  $effect(() => {
    const index = active;
    void tick().then(() => tabs?.querySelector<HTMLElement>(`[data-index="${index}"]`)?.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "smooth" }));
  });

  function settle() {
    const el = strip;
    if (touching || !el || el.clientWidth === 0) return;
    if (heading !== null) {
      if (Math.abs(el.scrollLeft - heading * el.clientWidth) > 2) return;
      heading = null;
    }
    const index = compactIndexAt(el.scrollLeft, el.clientWidth, deck.columns.length);
    if (index !== active) {
      active = index;
      saveCompactActive(viewer.pubkey, index);
    }
  }

  // scrollend のないブラウザもあるので、止まってしばらくしたら拾う
  function scrolled() {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, 120);
  }

  function released() {
    if (!touching) return;
    touching = false;
    scrolled();
  }

  onDestroy(() => clearTimeout(settleTimer));

  // 指の出入りは passive で聞く（縦のスクロールを待たせない）
  $effect(() => {
    const el = strip;
    if (!el) return;
    const start = () => {
      touching = true;
      heading = null;
    };
    el.addEventListener("touchstart", start, { passive: true });
    // 離したことは window で聞く。触れた投稿が描き直されて外れると、帯には touchend が届かない
    window.addEventListener("touchend", released, { passive: true });
    window.addEventListener("touchcancel", released, { passive: true });
    return () => {
      el.removeEventListener("touchstart", start);
      window.removeEventListener("touchend", released);
      window.removeEventListener("touchcancel", released);
    };
  });

  function reducedMotion(): boolean {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  /** その列へ滑らかに移る。今の列ならその列の一番上へ。 */
  function go(index: number) {
    const el = strip;
    if (!el) return;
    if (index === active && Math.abs(el.scrollLeft - index * el.clientWidth) < 2) {
      el.querySelector<HTMLElement>(`[data-slot="${index}"] .column`)?.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" });
      return;
    }
    active = index;
    heading = index;
    // scrollend のないブラウザや、送る途中で止まったときのために、しばらくしたら待つのをやめる
    setTimeout(() => {
      if (heading === index) {
        heading = null;
        scrolled();
      }
    }, 1000);
    saveCompactActive(viewer.pubkey, index);
    el.scrollTo({ left: index * el.clientWidth, behavior: reducedMotion() ? "auto" : "smooth" });
  }

  /** 足した列などを見せる。 */
  async function showColumn(id: string) {
    await tick();
    const index = deck.columns.findIndex((column) => column.id === id);
    if (index >= 0) go(index);
  }

  function closeDetail() {
    location.hash = "#/";
  }
</script>

<div class="compact-deck">
  <div
    class="strip"
    bind:this={strip}
    onscroll={scrolled}
    onscrollend={() => { clearTimeout(settleTimer); touching = false; heading = null; settle(); }}
  >
    {#each deck.columns as column, index (column.id)}
      <div class="slot" data-slot={index}>
        <DeckColumn {column} {index} count={deck.columns.length} onshow={showColumn} />
      </div>
    {/each}
    {#if deck.columns.length === 0}
      <p class="empty">列がありません。下の「＋」で足せます。</p>
    {/if}
  </div>

  {#if detailOpen}
    <section class="detail" aria-label={detailTitle}>
      <header>
        <button type="button" class="icon" onclick={() => history.back()} aria-label="戻る" title="戻る"><Icon name="arrowBack" size={20} /></button>
        <span class="title">{detailTitle}</span>
        <button type="button" class="icon" onclick={closeDetail} aria-label="閉じる" title="閉じる"><Icon name="close" size={20} /></button>
      </header>
      <div class="body"><RouteView {route} /></div>
    </section>
  {/if}

  <nav class="tabs" aria-label="列">
    <ol bind:this={tabs}>
      {#each deck.columns as column, index (column.id)}
        <li>
          <button
            type="button"
            data-index={index}
            class:active={!detailOpen && active === index}
            onclick={() => { if (detailOpen) closeDetail(); go(index); }}
            aria-label="{index + 1}番目の列: {columnTitle(column, viewer.pubkey)}"
            aria-current={active === index ? "true" : undefined}
            title={columnTitle(column, viewer.pubkey)}
          >
            <span><Icon name={COLUMN_ICONS[column.type]} />{#if column.type === "notifications" && notifications.unread > 0}<i class="badge-dot" aria-label="未読があります"></i>{/if}</span>
            <small>{index + 1}</small>
          </button>
        </li>
      {/each}
    </ol>
    <button type="button" class="side" class:active={adding} onclick={() => { adding = !adding; moreOpen = false; }} aria-label="列を足す" aria-expanded={adding} title="列を足す"><span><Icon name="add" /></span></button>
    <button type="button" class="side" class:active={moreOpen} onclick={() => { moreOpen = !moreOpen; adding = false; }} aria-label="その他" aria-expanded={moreOpen} title="その他"><span><Icon name="menu" /></span></button>
  </nav>

  {#if adding}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="sheet-back" onclick={(event) => { if (event.target === event.currentTarget) adding = false; }}>
      <div class="sheet add"><AddColumn close={() => (adding = false)} added={(id) => showColumn(id)} /></div>
    </div>
  {/if}

  {#if moreOpen}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="sheet-back" onclick={() => (moreOpen = false)}>
      <nav class="sheet more" aria-label="その他">
        {#if viewer.pubkey}<a href={profileHref(viewer.pubkey)}><Icon name="person" />プロフィール</a>{/if}
        <a href="#/chat"><Icon name="forum" />チャット</a>
        <a href="#/lists"><Icon name="listAlt" />リスト</a>
        <a href="#/bookmarks"><Icon name="bookmarkBorder" />ブックマーク</a>
        <button type="button" onclick={() => (jumpDialog.open = true)}><Icon name="history" />日時を指定して見る</button>
        <button type="button" onclick={() => (miniAppsDialog.open = true)}><Icon name="apps" />ミニアプリ</button>
        <a href="#/settings"><Icon name="settings" />設定</a>
        {#if TEST_RELAY}<p class="note">テストモード</p>{/if}
        {#if !viewer.canSign}<p class="note">見るだけ</p>{/if}
      </nav>
    </div>
  {/if}
</div>

<style>
  .compact-deck {
    --tabs-height: 60px;
    /* position を付けると重なりの基準ができ、中のシートが外の鉛筆のボタン（z-index 20）の下に回るので付けない */
    height: 100dvh;
    display: flex;
    flex-direction: column;
    background: var(--background);
  }
  .strip {
    flex: 1;
    min-height: 0;
    display: flex;
    overflow-x: auto;
    overflow-y: hidden;
    /* 1 枚ずつ止まる。端で払っても、ブラウザの「戻る」などに取られない */
    scroll-snap-type: x mandatory;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
    margin-bottom: calc(var(--tabs-height) + env(safe-area-inset-bottom));
  }
  .strip::-webkit-scrollbar {
    display: none;
  }
  .slot {
    flex: 0 0 100%;
    min-width: 0;
    height: 100%;
    display: flex;
    scroll-snap-align: start;
    scroll-snap-stop: always;
    /* 隠れた列の描き直しを、見えている列から切り離す */
    contain: layout paint;
  }
  /* 列の幅の設定（広い画面用）はここでは使わず、画面の幅いっぱいにする */
  .slot > :global(.column) {
    width: 100% !important;
    height: 100%;
    border-right: none;
  }
  .empty {
    color: var(--muted);
    padding: 16px;
  }
  .detail {
    --sticky-top: 48px;
    position: fixed;
    inset: 0 0 calc(var(--tabs-height) + env(safe-area-inset-bottom)) 0;
    z-index: 15;
    overflow-y: auto;
    overscroll-behavior: contain;
    background: var(--background);
  }
  .detail header {
    position: sticky;
    top: 0;
    z-index: 8;
    display: flex;
    align-items: center;
    gap: 4px;
    height: 48px;
    padding: 0 4px;
    background: color-mix(in srgb, var(--background) 92%, transparent);
    backdrop-filter: blur(8px);
    border-bottom: 1px solid var(--outline-variant);
  }
  .detail .title {
    flex: 1;
    font-weight: 700;
  }
  .detail .body {
    padding-bottom: 96px;
  }
  .icon {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    color: var(--muted);
    background: none;
    border: none;
    border-radius: 50%;
    cursor: pointer;
  }
  .tabs {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 20;
    display: flex;
    align-items: stretch;
    height: calc(var(--tabs-height) + env(safe-area-inset-bottom));
    padding-bottom: env(safe-area-inset-bottom);
    background: var(--container);
    border-top: 1px solid var(--outline-variant);
  }
  /* 文字を打っている間は、キーボードのすぐ上に投稿欄を置くので隠す（ふだんの画面と同じ） */
  :global(:root.typing) .tabs {
    display: none;
  }
  :global(:root.typing) .strip {
    margin-bottom: 0;
  }
  .tabs ol {
    flex: 1;
    min-width: 0;
    display: flex;
    margin: 0;
    padding: 0;
    list-style: none;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .tabs ol::-webkit-scrollbar {
    display: none;
  }
  .tabs li {
    flex: 1 0 56px;
    display: flex;
  }
  .tabs button {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1px;
    padding: 4px 0;
    font: inherit;
    color: var(--primary);
    background: none;
    border: none;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .tabs button span {
    position: relative;
    display: grid;
    place-items: center;
    width: 52px;
    height: 30px;
    border-radius: 999px;
    transition: background-color 0.2s;
  }
  .tabs button.active span {
    background: var(--secondary-container);
  }
  .tabs small {
    font-size: 0.65rem;
    color: var(--muted);
  }
  .tabs .side {
    flex: none;
    width: 56px;
    border-left: 1px solid var(--outline-variant);
  }
  .badge-dot {
    position: absolute;
    top: 3px;
    right: 12px;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #d33;
  }
  .sheet-back {
    position: fixed;
    inset: 0 0 calc(var(--tabs-height) + env(safe-area-inset-bottom)) 0;
    z-index: 25;
    display: flex;
    align-items: flex-end;
    background: rgb(0 0 0 / 0.25);
  }
  .sheet {
    width: 100%;
    max-height: 80%;
    overflow-y: auto;
    padding: 8px 0;
    background: var(--container);
    border-radius: 16px 16px 0 0;
    box-shadow: 0 -4px 16px rgb(0 0 0 / 0.15);
  }
  .sheet.add {
    padding: 8px;
  }
  .more a,
  .more button {
    display: flex;
    align-items: center;
    gap: 16px;
    width: 100%;
    padding: 12px 20px;
    font: inherit;
    text-align: left;
    color: var(--text);
    background: none;
    border: none;
    text-decoration: none;
    cursor: pointer;
  }
  .more :global(svg) {
    color: var(--primary);
  }
  .note {
    margin: 4px 20px;
    font-size: 0.8em;
    color: var(--muted);
  }
</style>
