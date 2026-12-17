<script lang="ts">
  import { tick, untrack } from "svelte";
  import { profileHref, router } from "./lib/router.svelte";
  import { settings } from "./lib/store/settings.svelte";
  import { notifications } from "./lib/store/notifications.svelte";
  import { profiles } from "./lib/store/cache.svelte";
  import { pendingShare } from "./lib/store/share.svelte";
  import { appendShared } from "./lib/domain/share";
  import { actions } from "./lib/store/actions.svelte";
  import { deck } from "./lib/store/deck.svelte";
  import { composer } from "./lib/store/composer.svelte";
  import { home } from "./lib/store/home.svelte";
  import { lists } from "./lib/store/lists.svelte";
  import { pwa } from "./lib/store/pwa.svelte";
  import { toast } from "./lib/store/toast.svelte";
  import { viewer } from "./lib/store/viewer.svelte";
  import Composer from "./lib/ui/Composer.svelte";
  import { attachGestures, neighbor, swipeDecision } from "./lib/ui/gestures";
  import HomeFeed from "./lib/ui/HomeFeed.svelte";
  import Icon from "./lib/ui/Icon.svelte";
  import { TEST_RELAY } from "./lib/nostr/testMode";
  import { pool } from "./lib/nostr/pool";
  import { relaySet } from "./lib/nostr/relayUrl";
  import { globalRelays } from "./lib/store/global";
  import { searchRelays } from "./lib/store/search.svelte";
  import RouteView from "./lib/ui/RouteView.svelte";
  import NotificationsPanel from "./lib/ui/NotificationsPanel.svelte";
  import SearchPanel from "./lib/ui/SearchPanel.svelte";
  import ChatPanel from "./lib/ui/ChatPanel.svelte";
  import Profile from "./lib/ui/Profile.svelte";
  import ListConfirmDialog from "./lib/ui/ListConfirmDialog.svelte";
  import EmojiPackSheet from "./lib/ui/EmojiPackSheet.svelte";
  import InteractionMenu from "./lib/ui/InteractionMenu.svelte";
  import FlowSummary from "./lib/ui/FlowSummary.svelte";
  import HoverProfileCard from "./lib/ui/HoverProfileCard.svelte";
  import JumpDialog from "./lib/ui/JumpDialog.svelte";
  import MiniAppsDialog from "./lib/ui/MiniAppsDialog.svelte";
  import PeusaLayer from "./lib/ui/PeusaLayer.svelte";
  import PeusaMood from "./lib/ui/PeusaMood.svelte";
  import { peusaFailure, peusaOn, peusaPicture } from "./lib/store/peusa.svelte";
  import { jumpDialog } from "./lib/store/jump.svelte";
  import { miniAppsDialog } from "./lib/store/miniApps.svelte";
  import Setup from "./lib/ui/Setup.svelte";

  // 設定が変わるたびに当て直して保存する（apply が読む項目が変わると、もう一度走る）
  $effect(() => {
    settings.apply();
  });

  // 見る人が決まったら、リレーとフォローを読んでからホームを読む。ホームはほかの画面を開いている間も残す
  $effect(() => {
    const pubkey = viewer.pubkey;
    if (!pubkey) return;
    return untrack(() => {
      // ブロックしたリレーは、どこにもつなぐ前に当てる（技術資料 4.6）
      viewer.restoreBlockedRelays(pubkey);
      deck.load(pubkey);
      viewer.restoreMutes(pubkey);
      home.open(pubkey);
      actions.load();
      notifications.prepare(pubkey);
      void viewer.load().then(() => {
        if (viewer.pubkey !== pubkey) return;
        // 読んだフォロー・ミュート一覧を履歴と比べて取り込む（大きく減っていたら知らせる）
        void lists.adopt();
        home.start();
        // 通知は開いていなくても読む（タブの印のため）
        notifications.start(pubkey);
      });
      return () => {
        home.close();
        notifications.stop();
      };
    });
  });

  // ほかのアプリから共有された文は、署名できるアカウントなら投稿欄の本文の後ろに入れて開く（Android 版の receiveShared）
  $effect(() => {
    const text = pendingShare.text;
    if (!text || !viewer.pubkey || !viewer.ready) return;
    untrack(() => {
      pendingShare.text = null;
      if (!viewer.canSign) {
        toast.show("見るだけのアカウントでは、共有された文を投稿できません");
        return;
      }
      composer.show("post");
      composer.text = appendShared(composer.text, text);
      composer.saveDraft();
    });
  });

  // 自分の Lightning アドレスが分かったら、zap レシートを署名してよい鍵を 1 回だけ聞く（偽の zap を通知に出さない）
  $effect(() => {
    const pubkey = viewer.pubkey;
    if (pubkey && profiles.get(pubkey)?.profile.lud16) untrack(() => notifications.learnZapIssuer(pubkey));
  });

  // 設定でオンにしていて署名できるときだけ、リレーの認証（NIP-42）に答える
  $effect(() => {
    const enabled = settings.relayAuth && viewer.canSign;
    // 認証で自分の公開鍵を名乗るのは、自分で選んだリレー（読み書き・検索・グローバル）と、送っている最中のリレーだけ
    // （ほかの人の投稿を読むためだけにつないだリレーには名乗らない。Android 版の configureAuth と同じ）
    const me = viewer.pubkey;
    const chosen = new Set(relaySet([...viewer.readRelays, ...viewer.writeRelays, ...searchRelays(me), ...globalRelays(me)]));
    pool.authenticator = enabled
      ? async (url, challenge, sending) => {
          if (!sending && !chosen.has(url)) return null;
          try {
            const signer = await viewer.getSigner();
            return await signer.sign({ kind: 22242, created_at: Math.floor(Date.now() / 1000), tags: [["relay", url], ["challenge", challenge]], content: "" });
          } catch {
            return null;
          }
        }
      : null;
  });

  const route = $derived(router.route);
  const onHome = $derived(route.name === "home");

  // カラム表示のときは、画面全体ではなく列ごとに動かす
  $effect(() => {
    document.documentElement.classList.toggle("deck", deck.active && !!viewer.pubkey);
  });

  // ホームのスクロール位置を、ほかの画面から戻ったときに戻す
  let homeScroll = 0;
  let wasHome = true;
  $effect(() => {
    const now = onHome;
    untrack(() => {
      if (deck.active) return;
      if (now && !wasHome) requestAnimationFrame(() => window.scrollTo(0, homeScroll));
      else if (!now && wasHome) window.scrollTo(0, 0);
      wasHome = now;
    });
  });
  function rememberScroll() {
    if (onHome && !deck.active) homeScroll = window.scrollY;
  }

  // スマホの指の操作（Android 版と同じ）: 左右のスワイプで隣のタブへ、いちばん上で引っぱって読み直す
  let mainElement = $state<HTMLElement>();
  let pullDistance = $state(0);
  let pullReady = $state(false);
  let refreshing = $state(false);
  // Android 版と同じく、スワイプで回るのはホーム・通知・検索・チャットの 4 つ（設定で自分のプロフィールも）
  const tabHrefs = $derived(["#/", "#/notifications", "#/search", "#/chat", ...(settings.profileInPager && viewer.pubkey ? [profileHref(viewer.pubkey)] : [])]);
  const tabIndex = $derived.by(() => {
    if (route.name === "home") return 0;
    if (route.name === "notifications") return 1;
    if (route.name === "search") return 2;
    if (route.name === "chat" && route.channel === null) return 3;
    if (settings.profileInPager && route.name === "profile" && route.pubkey === viewer.pubkey) return 4;
    return -1;
  });
  /** 「その他」のメニュー（Android 版の MoreMenu: プロフィール・リスト・ブックマーク・設定など）。 */
  let moreOpen = $state(false);
  const inMore = $derived(route.name === "bookmarks" || route.name === "lists" || route.name === "relaySets" || route.name === "settings" || (route.name === "profile" && route.pubkey === viewer.pubkey));

  /**
   * 横に払っている間、画面を指に付いて動かし、隣のタブの画面を横に並べて一緒に見せる（Web 版だけ）。今の画面と隣の
   * 画面を載せた帯（.track）を動かし、main の幅で切り取る。隣の画面は、払い始めたときの見えている範囲（上のバーの下から
   * 下の端まで）に置く。ホームはいつも描いてあるものを、ほかのタブはその間だけ描く。離したら、移るなら隣が来るまで
   * 滑らせてからタブを替え（同じ位置に本物の画面が出る）、戻すなら元の位置へ滑らせる。動きを減らす設定の端末では、
   * これまでどおり離したときに切り替えるだけ。
   */
  let slide = $state(0);
  let slideMs = $state(0);
  let slideRun = 0;
  /** 横に並べている隣のタブ（番号）と、右（1）か左（-1）か。 */
  let peer = $state<{ index: number; side: -1 | 1 } | null>(null);
  /** 隣の画面を置く高さ（帯の上から）と、見せる高さ。 */
  let peerTop = $state(0);
  let peerHeight = $state(0);
  /** 隣がホームのとき、前に読んでいた位置。 */
  let peerHomeScroll = $state(0);
  let trackElement = $state<HTMLElement>();

  function slideTo(x: number, ms: number): Promise<void> {
    slideMs = ms;
    slide = x;
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function swipeDragging(dx: number) {
    slideRun++;
    slideMs = 0;
    if (dx === 0) return;
    const side = dx < 0 ? 1 : -1;
    if (!peer || peer.side !== side) {
      const header = document.querySelector("header.bar")?.getBoundingClientRect().bottom ?? 0;
      peerTop = header - (trackElement?.getBoundingClientRect().top ?? 0);
      peerHeight = window.innerHeight - header;
      peerHomeScroll = homeScroll;
      peer = { index: neighbor(tabIndex, side, tabHrefs.length), side };
    }
    slide = dx;
  }

  async function swipeReleased(dx: number, velocity: number) {
    const run = ++slideRun;
    const width = mainElement?.clientWidth ?? window.innerWidth;
    const direction = tabIndex < 0 || !peer ? 0 : swipeDecision(dx, velocity, width);
    if (direction === 0 || !peer || peer.side !== direction) {
      await slideTo(0, 180);
      if (run === slideRun) peer = null;
      return;
    }
    const target = peer.index;
    await slideTo(-direction * width, 200);
    if (run !== slideRun) return;
    location.hash = tabHrefs[target];
    await new Promise((resolve) => setTimeout(resolve, 0));
    await tick();
    // 隣に見せていたのと同じ位置に本物の画面を出す（ホームは前に読んでいた位置、ほかのタブは一番上）
    window.scrollTo(0, target === 0 ? homeScroll : 0);
    slideMs = 0;
    slide = 0;
    peer = null;
  }

  $effect(() => {
    if (!mainElement || deck.active) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    return attachGestures(mainElement, {
      swipe: (direction) => {
        if (tabIndex < 0 || composer.open) return;
        location.hash = tabHrefs[neighbor(tabIndex, direction, tabHrefs.length)];
      },
      ...(smooth
        ? {
            canSwipe: () => tabIndex >= 0 && !composer.open,
            dragging: swipeDragging,
            released: (dx: number, velocity: number) => void swipeReleased(dx, velocity),
          }
        : {}),
      canPull: () => (route.name === "home" || route.name === "notifications") && !refreshing,
      pull: async () => {
        refreshing = true;
        try {
          if (route.name === "notifications") notifications.refresh();
          else await (home.tab === "global" ? home.global : home.following)?.start();
        } finally {
          refreshing = false;
        }
      },
      pulling: (distance, ready) => {
        pullDistance = distance;
        pullReady = ready;
      },
    });
  });

  // 文字を打っている間（スマホのキーボードが出ている間）は、下のタブを隠す（Android 版と同じ）
  let typing = $state(false);
  const coarse = window.matchMedia("(pointer: coarse)");
  function focusChanged() {
    const active = document.activeElement;
    typing = coarse.matches && !!active?.matches("textarea, input:not([type=checkbox]):not([type=radio]):not([type=file]), [contenteditable]");
  }
  $effect(() => {
    document.documentElement.classList.toggle("typing", typing);
  });

  function tapHome(event: MouseEvent) {
    // 開いている画面のタブをもう一度押すと一番上へ
    if (onHome) {
      event.preventDefault();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }
</script>

<svelte:window onscroll={rememberScroll} onfocusin={focusChanged} onfocusout={() => setTimeout(focusChanged, 0)} />

{#if !viewer.pubkey || viewer.adding}
  <main><Setup /></main>
{:else}
  {#if deck.active}
    <!-- カラム表示は横長の画面だけで使うので、別に読み込む -->
    {#await import("./lib/ui/Deck.svelte") then { default: Deck }}<Deck />{/await}
  {:else}
    <header class="bar">
      {#if !onHome}<button type="button" class="back" onclick={() => history.back()} aria-label="戻る"><Icon name="arrowBack" /></button>{/if}
      <a class="logo" href="#/" onclick={tapHome}>ぺにょったー</a>
      <span class="badge">{viewer.canSign ? "Web 版" : "Web 版・見るだけ"}</span>
      {#if TEST_RELAY}<span class="badge test">テストモード</span>{/if}
      {#if peusaOn("mood") && onHome}<PeusaMood />{/if}
    </header>

    {#if pullDistance > 0 || refreshing}
      <div class="pull" class:ready={pullReady} style:height="{refreshing ? 40 : pullDistance}px" role="status">
        {refreshing ? "読み込んでいます…" : pullReady ? "離すと読み直します" : "引っぱって読み直す"}
      </div>
    {/if}
    <main bind:this={mainElement}>
      <div class="track" bind:this={trackElement} style:transform={slide !== 0 ? `translateX(${slide}px)` : null} style:transition={slideMs > 0 ? `transform ${slideMs}ms ease-out` : null}>
        <!-- ホームはほかの画面を開いている間も残す。払っている間の隣がホームなら、隣の位置に出す -->
        <div
          hidden={!onHome && peer?.index !== 0}
          class:peer={!onHome && peer?.index === 0}
          style:top={!onHome && peer?.index === 0 ? `${peerTop}px` : null}
          style:height={!onHome && peer?.index === 0 ? `${peerHeight}px` : null}
          style:left={!onHome && peer?.index === 0 ? `${peer.side * 100}%` : null}
        >
          <div style:transform={!onHome && peer?.index === 0 ? `translateY(${-peerHomeScroll}px)` : null}><HomeFeed /></div>
        </div>
        <RouteView {route} />
        {#if peer && peer.index !== 0}
          <div class="peer" style:top="{peerTop}px" style:height="{peerHeight}px" style:left="{peer.side * 100}%" aria-hidden="true">
            {#if peer.index === 1 && viewer.pubkey}<NotificationsPanel me={viewer.pubkey} />
            {:else if peer.index === 2}<SearchPanel q="" />
            {:else if peer.index === 3}<ChatPanel />
            {:else if peer.index === 4 && viewer.pubkey}<Profile pubkey={viewer.pubkey} />{/if}
          </div>
        {/if}
      </div>
    </main>

    <nav class="tabs" class:hidden-by-keyboard={typing}>
      <a href="#/" class:active={onHome} onclick={tapHome}><span><Icon name="home" peusa={0} /></span>ホーム</a>
      <a href="#/notifications" class:active={route.name === "notifications"} onclick={(event) => {
        if (route.name === "notifications") { event.preventDefault(); window.scrollTo({ top: 0, behavior: "smooth" }); }
      }}>
        <span class="badged"><Icon name="notificationsNone" peusa={1} />{#if notifications.unread > 0}<i class="badge-dot" aria-label="未読があります"></i>{/if}</span>通知
      </a>
      <a href="#/search" class:active={route.name === "search"}><span><Icon name="search" peusa={2} /></span>検索</a>
      <a href="#/chat" class:active={route.name === "chat"}><span><Icon name="forum" peusa={3} /></span>チャット</a>
      <button type="button" class:active={inMore || moreOpen} onclick={() => (moreOpen = !moreOpen)} aria-expanded={moreOpen}>
        <span><Icon name="menu" peusa={4} /></span>その他
      </button>
    </nav>
  {/if}

  {#if moreOpen && !deck.active}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="more-back" onclick={() => (moreOpen = false)}>
      <nav class="more-sheet" aria-label="その他">
        <a href={profileHref(viewer.pubkey)} onclick={() => (moreOpen = false)}><Icon name="person" peusa={5} />プロフィール</a>
        <a href="#/lists" onclick={() => (moreOpen = false)}><Icon name="listAlt" peusa={7} />リスト</a>
        <a href="#/bookmarks" onclick={() => (moreOpen = false)}><Icon name="bookmarkBorder" peusa={8} />ブックマーク</a>
        <button type="button" onclick={() => { moreOpen = false; jumpDialog.open = true; }}><Icon name="history" peusa={9} />日時を指定して見る</button>
        <button type="button" onclick={() => { moreOpen = false; miniAppsDialog.open = true; }}><Icon name="apps" peusa={10} />ミニアプリ</button>
        <a href="#/settings" onclick={() => (moreOpen = false)}><Icon name="settings" peusa={11} />設定</a>
      </nav>
    </div>
  {/if}
  <!-- チャットには自分の入力欄があるので、投稿欄は引用するときだけ出す（Android 版と同じ） -->
  {#if viewer.canSign && !deck.active && (composer.open || route.name !== "chat")}<Composer />{/if}
  <EmojiPackSheet />
  <InteractionMenu />
  <FlowSummary />
  <HoverProfileCard />
  <JumpDialog />
  <MiniAppsDialog />
  {#if settings.peusaMode}<PeusaLayer />{/if}
  <ListConfirmDialog />
  {#if toast.message}<div class="toast" role="status">{#if peusaOn("snackbar") && peusaFailure(toast.message)}<img class="toast-peusa" src={peusaPicture("error-noChar")} alt="" width="44" height="44" data-testid="peusa-error" />{/if}{toast.message}</div>{/if}
  {#if pwa.updateReady}
    <div class="update" role="status">
      新しい版があります
      <button type="button" onclick={() => pwa.reload()}>読み込み直す</button>
    </div>
  {/if}
{/if}

<style>
  .bar {
    position: sticky;
    top: 0;
    z-index: 10;
    display: flex;
    align-items: center;
    gap: 8px;
    height: 52px;
    padding: 0 16px;
    background: color-mix(in srgb, var(--background) 92%, transparent);
    backdrop-filter: blur(8px);
    border-bottom: 1px solid var(--outline-variant);
  }
  .logo {
    font-weight: 700;
    font-size: 1.1rem;
    color: var(--primary);
    text-decoration: none;
  }
  .badge {
    font-size: 0.75rem;
    color: var(--secondary);
    background: var(--secondary-container);
    border-radius: 999px;
    padding: 2px 8px;
  }
  .update {
    position: fixed;
    top: calc(8px + env(safe-area-inset-top));
    left: 50%;
    transform: translateX(-50%);
    z-index: 30;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 8px 8px 16px;
    border-radius: 999px;
    background: var(--primary);
    color: var(--on-primary);
    font-size: 0.9em;
    box-shadow: 0 4px 12px rgb(0 0 0 / 0.2);
  }
  .update button {
    font: inherit;
    font-weight: 600;
    padding: 4px 12px;
    border: none;
    border-radius: 999px;
    background: var(--on-primary);
    color: var(--primary);
    cursor: pointer;
  }
  .toast-peusa {
    vertical-align: middle;
    margin-right: 8px;
  }
  .toast {
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    bottom: calc(80px + env(safe-area-inset-bottom));
    z-index: 30;
    max-width: min(90vw, 480px);
    padding: 10px 16px;
    border-radius: 10px;
    background: var(--text);
    color: var(--background);
    font-size: 0.9em;
    box-shadow: 0 4px 12px rgb(0 0 0 / 0.2);
  }
  .badge.test {
    color: #8a5a00;
    background: #fff3cd;
  }
  .back {
    display: grid;
    place-items: center;
    color: var(--text);
    background: none;
    border: none;
    border-radius: 50%;
    cursor: pointer;
    width: 40px;
    height: 40px;
    margin-left: -8px;
  }
  main {
    padding-bottom: 72px;
    /* 中身の短い画面（検索・チャットの一覧）でも、下の端まで払えるように画面の高さまで伸ばす */
    box-sizing: border-box;
    min-height: calc(100dvh - 52px);
    /* 払っている間、横に並べた隣の画面は main の幅の外を切る（overflow-x: clip は縦の貼りつきを壊さない） */
    overflow-x: clip;
  }
  .track {
    position: relative;
  }
  .peer {
    position: absolute;
    width: 100%;
    overflow: hidden;
    pointer-events: none;
    background: var(--background);
  }
  /* 払っている間、画面が横にはみ出しても、横にスクロールできるようにしない */
  :global(html) {
    overflow-x: clip;
  }
  .tabs {
    position: fixed;
    z-index: 20;
    bottom: 0;
    left: 50%;
    transform: translateX(-50%);
    width: 100%;
    max-width: var(--column);
    display: flex;
    background: var(--container);
    border-top: 1px solid var(--outline-variant);
    padding-bottom: env(safe-area-inset-bottom);
  }
  .tabs button {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    padding: 8px 0;
    font: inherit;
    font-size: 0.75rem;
    color: var(--muted);
    background: none;
    border: none;
    cursor: pointer;
  }
  .tabs button span {
    display: grid;
    place-items: center;
    width: 56px;
    height: 28px;
    border-radius: 999px;
  }
  .tabs button.active {
    color: var(--text);
    font-weight: 600;
  }
  .tabs button.active span {
    background: var(--secondary-container);
  }
  .more-back {
    position: fixed;
    inset: 0;
    z-index: 40;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    background: rgb(0 0 0 / 0.35);
  }
  .more-sheet {
    display: grid;
    width: min(100%, var(--column));
    padding: 8px 0 calc(72px + env(safe-area-inset-bottom));
    background: var(--container);
    border-radius: 16px 16px 0 0;
  }
  .more-sheet a,
  .more-sheet button {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 14px 24px;
    color: var(--text);
    text-decoration: none;
  }
  .more-sheet button {
    width: 100%;
    font: inherit;
    text-align: left;
    background: none;
    border: none;
    cursor: pointer;
  }
  .more-sheet a:hover,
  .more-sheet button:hover {
    background: var(--surface-low);
  }
  .tabs.hidden-by-keyboard {
    display: none;
  }
  .pull {
    display: grid;
    place-items: center;
    overflow: hidden;
    font-size: 0.8em;
    color: var(--muted);
    transition: height 0.1s;
  }
  .pull.ready {
    color: var(--primary);
    font-weight: 600;
  }
  .tabs a {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    padding: 8px 0;
    font-size: 0.75rem;
    color: var(--muted);
    text-decoration: none;
  }
  .tabs a span {
    display: grid;
    place-items: center;
    width: 56px;
    height: 28px;
    border-radius: 999px;
  }
  .tabs a.active {
    color: var(--text);
    font-weight: 600;
  }
  .badged {
    position: relative;
  }
  .badge-dot {
    position: absolute;
    top: 2px;
    left: calc(50% + 6px);
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #d33;
  }
  .tabs a.active span {
    background: var(--secondary-container);
  }
</style>
