<script lang="ts">
  import { untrack } from "svelte";
  import { clientName, contentWarning, isLongBody, proxyOrigin, subjectToShow } from "../domain/cardInfo";
  import { reactionDisplay } from "../domain/emojis";
  import { embedsIn } from "../domain/embeds";
  import { visibleText } from "../domain/hiddenMessages";
  import { parsePoll } from "../domain/extraEvents";
  import { compact, faceContent, withOwnReaction, type ReactionTally } from "../domain/interactions";
  import { emojisOf, mediaOf, quoteCards, segments, withoutMedia, withoutQuoteLink } from "../domain/content";
  import { address, parent } from "../domain/threads";
  import { isHex64, tagValue, type Event } from "../nostr/events";
  import { isEmptyCard, kindCard, kindLabel, kindLine } from "../domain/kindCards";
  import { aroundHref, flowHref, profileHref, talkHref, threadHref, writeHref } from "../router.svelte";
  import { home } from "../store/home.svelte";
  import { displayName, notes, profiles, requestNote } from "../store/cache.svelte";
  import { actions } from "../store/actions.svelte";
  import { composer } from "../store/composer.svelte";
  import { counts, deletedNotes, requestInteractions } from "../store/interactions.svelte";
  import { lists } from "../store/lists.svelte";
  import { settings } from "../store/settings.svelte";
  import { requestStatuses, statuses } from "../store/statuses.svelte";
  import { toast } from "../store/toast.svelte";
  import { viewer } from "../store/viewer.svelte";
  import { isMuted, mutedLabel } from "../store/mutes";
  import Avatar from "./Avatar.svelte";
  import { clock } from "./clock.svelte";
  import Content from "./Content.svelte";
  import EmbedView from "./EmbedView.svelte";
  import EmojiPicker from "./EmojiPicker.svelte";
  import { openInteractionMenu } from "../store/interactionMenu.svelte";
  import HiddenMessage from "./HiddenMessage.svelte";
  import Icon from "./Icon.svelte";
  import MediaGrid from "./MediaGrid.svelte";
  import PollView from "./PollView.svelte";
  import QuoteCard from "./QuoteCard.svelte";
  import { useNavigate } from "./navigation";
  import { plainTap } from "./tap";
  import { fullTime, postTime } from "./time";
  import PackEmoji from "./PackEmoji.svelte";
  import NoteActionSheet, { type SheetSection } from "./NoteActionSheet.svelte";
  import { longPress } from "./longPress";

  /**
   * 投稿 1 件（Android 版の NoteCell と PostActions）。nested は引用カードの中（引用カードをさらに入れない）。
   * reaction はリアクションの列で、その人のリアクション。
   *
   * 並び: リポスト・リアクションの印 → 名前・@ユーザー名・クライアント名・時刻 → ステータス → 返信元 → 注意書き →
   * 件名・本文（長ければ「続きを読む」）→ 引用カード → 画像・動画 → 橋渡し元 → 操作（返信・引用・リポスト・
   * 1 タップリアクション・絵文字・「…」）。
   */
  let { note, repost, reaction, nested = false, selected = false }: { note: Event; repost?: Event; reaction?: Event; nested?: boolean; selected?: boolean } = $props();

  const MEDIA_KINDS = [20, 21, 22, 34235, 34236];
  const navigate = useNavigate();

  /** カードのどこを押しても投稿詳細を開く（投稿詳細で選んでいる投稿は除く）。引用カードは引用元を開く。 */
  function tapCard(event: MouseEvent) {
    if (selected || !plainTap(event)) return;
    event.stopPropagation();
    navigate(href);
  }
  /** 超コンパクトモード: 名前・時刻・本文（と返信先・引用カード）だけ。操作は長押しのシート（投稿の詳細で選んだ投稿はいつもの表示）。 */
  const ultra = $derived(settings.ultraCompact && !nested && !selected);
  let sheetOpen = $state(false);
  const media = $derived(mediaOf(note));
  // 引用カードは q タグと本文の note・nevent を 3 件まで（Android 版の Quotes.cards）。引用カードの中では出さない
  const quotes = $derived(nested ? [] : quoteCards(note));
  const body = $derived(withoutQuoteLink(withoutMedia(note.content, media), quotes.map((q) => q.id)));
  const emojis = $derived(emojisOf(note));
  const profile = $derived(profiles.get(note.pubkey)?.profile);
  /** 名前の横の @ユーザー名（表示名と別の name があるとき）。 */
  const username = $derived(profile?.name && profile.displayName && profile.name !== profile.displayName ? profile.name : null);
  const client = $derived(settings.showClientTags && !ultra ? clientName(note) : null);
  const status = $derived(settings.showStatuses && !nested && !ultra ? statuses.get(note.pubkey)?.[0] : undefined);
  const warning = $derived(contentWarning(note));
  const subject = $derived(note.kind === 1 || note.kind === 1111 ? subjectToShow(note, body) : null);
  const title = $derived(note.kind !== 1 && note.kind !== 1111 ? tagValue(note, "title") ?? tagValue(note, "subject") : null);
  const proxy = $derived(proxyOrigin(note));
  /** 本文のリンクの埋め込み（YouTube・X など、2 件まで。引用カードの中では出さない）。 */
  const embeds = $derived(nested ? [] : embedsIn(body));
  // 長い本文は 8 行でたたむ。投稿の詳細で選んだ投稿は、開いたときから全部出す（「長い投稿が全部表示されない」という意見から）
  const long = $derived(!selected && isLongBody(visibleText(body)));
  const parentId = $derived(parent(note));
  const parentNote = $derived(parentId ? notes.get(parentId) : undefined);
  const parentWarning = $derived(parentNote ? contentWarning(parentNote) : null);
  /** 返信先として名前を出す人（作者以外の最初の p。引用カードの中だけ）。 */
  const replyTo = $derived.by(() => {
    if (parentId === null) return null;
    return note.tags.find((tag) => tag[0] === "p" && isHex64(tag[1]) && tag[1] !== note.pubkey)?.[1] ?? null;
  });
  const poll = $derived(note.kind === 1068 ? parsePoll(note) : null);
  let reporting = $state(false);
  /** リンクのブックマークに足すリンク（「…」の「リンクをブックマーク」）。 */
  let bookmarkingLink = $state<string | null>(null);
  /** 本文のリンク（画像・動画でないもの、3 件まで）。 */
  function noteLinks(): string[] {
    const shown = new Set(media.map((m) => m.url));
    const links = segments(note.content, new Map()).flatMap((s) => (s.type === "link" && !shown.has(s.url) ? [s.url] : []));
    return [...new Set(links)].slice(0, 3);
  }
  const hostOf = (url: string) => {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return url;
    }
  };
  let zapping = $state(false);
  // 本文として描く種類（技術資料 8.5。42 はパブリックチャットのメッセージ）
  const known = $derived([1, 1111, 42, 30023, 1068, ...MEDIA_KINDS].includes(note.kind));
  const href = $derived(threadHref(note.id, note.pubkey));
  const count = $derived(counts.get(note.id));
  const deleted = $derived(deletedNotes.has(note.id));
  const mine = $derived(note.pubkey === viewer.pubkey);

  /** 削除が依頼された投稿を開いているか。 */
  let shown = $state(false);
  /** 注意書き付きの投稿を開いたか。 */
  let revealed = $state(false);
  /** 長い本文を開いたか。 */
  let expanded = $state(false);
  let mediaRevealed = $state(false);
  /** 設定で出さない画像・動画（押すと出す）。 */
  const hiddenMedia = $derived(mediaRevealed ? 0 : media.filter((item) => (item.video ? !settings.showVideos : !settings.showImages)).length);
  const shownMedia = $derived(mediaRevealed ? media : media.filter((item) => (item.video ? settings.showVideos : settings.showImages)));
  /** リポスト・引用のメニューを開いているか。 */
  let menuOpen = $state(false);
  /** 絵文字のパレットを開いているか。 */
  let pickerOpen = $state(false);
  /** 「…」のメニューを開いているか。confirming は削除の確かめ中。 */
  let moreOpen = $state(false);
  let confirming = $state(false);
  /**
   * 「…」の中で開いているまとまり（流れを見る・コピー・共有・ミュート）。似た項目はまとめて、同じメニューの中で開く。
   * 中身が 1 つのまとまりはその項目をそのまま出す（Android 版の PostActions の moreGroup と同じ）。
   */
  let moreGroup = $state<string | null>(null);
  interface MenuEntry { label: string; run: () => void; disabled?: boolean; danger?: boolean }
  function runEntry(entry: MenuEntry) {
    moreOpen = false;
    moreGroup = null;
    entry.run();
  }
  const flowEntries = (): MenuEntry[] => [
    // 前後の投稿。リポストで出ているときは、リポストした人のその後も
    { label: "この時点のタイムライン", run: () => navigate(aroundHref(note.id, "following", note.pubkey)) },
    ...(repost ? [{ label: "リポストした人のその後", run: () => navigate(aroundHref(repost.id, "author", repost.pubkey)) }] : []),
    // たぶんこの流れ（同じ話題らしい前後の投稿）
    ...(note.kind === 1 && settings.topicTools ? [{ label: "たぶんこの流れ", run: () => navigate(flowHref(note.id, note.pubkey, home.tab)) }] : []),
    // 返信なら、返信した人と返信先の人の 2 人のやり取りだけ
    ...(replyTo && replyTo !== note.pubkey ? [{ label: "この 2 人の会話", run: () => navigate(talkHref(note.pubkey, replyTo)) }] : []),
  ];
  const copyEntries = (): MenuEntry[] => [
    { label: "テキストをコピー", run: () => void copy(note.content, "投稿本文") },
    { label: "IDをコピー", run: () => void copy(`nostr:${href.replace("#/e/", "")}`, "投稿ID") },
    { label: "イベントID（16進）をコピー", run: () => void copy(note.id, "イベントID") },
    ...(typeof navigator.share === "function" ? [{ label: "テキストを共有", run: () => void share() }] : []),
    { label: "イベントJSONを確認", run: () => jsonDialog?.showModal() },
  ];
  const muteEntries = (): MenuEntry[] => viewer.canSign && !mine ? [
    { label: "この投稿をミュート", run: () => void lists.mutePost(note.id), disabled: lists.busy.has(10000) },
    { label: `${displayName(note.pubkey)} をミュート`, run: () => void lists.muteUser(note.pubkey), disabled: lists.busy.has(10000) },
  ] : [];
  /** 長押しのシートの項目（「…」と同じものを見出しごとに）。 */
  function sheetSections(): SheetSection[] {
    const addressRef = note.kind >= 30000 && note.kind < 40000 ? address(note) : null;
    const bookmarked = viewer.bookmarks.has(note.id) || (!!addressRef && viewer.bookmarks.has(addressRef));
    return [
      { title: "流れを見る", entries: flowEntries() },
      { title: "コピー・共有", entries: copyEntries() },
      { title: "ブックマーク", entries: [
        ...(viewer.canSign ? [{ label: bookmarked ? "ブックマークから外す" : "ブックマークに追加", disabled: lists.busy.has(10003),
          run: () => void (bookmarked ? lists.unbookmark({ id: note.id, address: addressRef }) : lists.bookmark({ id: note.id, address: addressRef })) }] : []),
        ...(viewer.pubkey ? noteLinks().map((link) => ({ label: `リンクをブックマーク（${hostOf(link)}）`, run: () => (bookmarkingLink = link) })) : []),
      ] },
      { title: "ミュート", entries: muteEntries() },
      { entries: [
        ...(viewer.pubkey ? [{ label: "ブロードキャスト（書き込みリレーへ送る）", run: () => void actions.broadcast(note) }] : []),
        ...(viewer.canSign && !mine ? [{ label: "通報", danger: true, run: () => (reporting = true) }] : []),
        ...(viewer.canSign && mine && note.kind === 30023 ? [{ label: "この記事を編集", run: () => navigate(writeHref(tagValue(note, "d") ?? "")) }] : []),
        ...(viewer.canSign && mine ? [{ label: "投稿を削除", danger: true, disabled: actions.busy.has(note.id),
          confirm: "投稿を削除しますか？ 削除をリレーに依頼します。ほかのアプリやリレーには残ることがあります。", run: () => void actions.deletePost(note) }] : []),
      ] },
    ];
  }
  let moreAnchor = $state<HTMLElement>();
  let jsonDialog = $state<HTMLDialogElement>();
  let parentState = $state<"loading" | "missing" | null>(null);

  // 返信元を読む（なければ取りに行く）
  $effect(() => {
    const id = parentId;
    if (!id || nested || notes.has(id)) return;
    untrack(() => {
      parentState = "loading";
      const hint = note.tags.find((tag) => tag[0] === "e" && tag[1] === id)?.[2];
      void requestNote(id, hint ? [hint] : [], replyTo ?? undefined).then((found) => (parentState = found ? null : "missing"));
    });
  });

  function retryParent() {
    if (!parentId) return;
    parentState = "loading";
    void requestNote(parentId, [], replyTo ?? undefined).then((found) => (parentState = found ? null : "missing"));
  }

  async function copy(text: string, label: string) {
    moreOpen = false;
    try {
      await navigator.clipboard.writeText(text);
      toast.show(`${label}をコピーしました`);
    } catch {
      toast.show("コピーできませんでした");
    }
  }

  async function share() {
    moreOpen = false;
    try {
      await navigator.share({ text: note.content });
    } catch {
      // 共有をやめたときも何もしない
    }
  }

  /** 1 タップリアクション（設定の「リアクション」で選んだもの）。リアクション済みなら取り消す。 */
  function oneTap() {
    if (actions.reactionTo(note.id)) void actions.unreact(note);
    else void actions.react(note, settings.oneTap.content, settings.oneTap.emoji);
  }

  // メニューの外を押したら閉じる（開いている間だけ聞く。一覧には投稿が千件ほど並ぶので）
  $effect(() => {
    if (!moreOpen) return;
    const close = (event: MouseEvent) => {
      if (moreAnchor?.contains(event.target as Node)) return;
      moreOpen = false;
      confirming = false;
    };
    window.addEventListener("click", close, true);
    return () => window.removeEventListener("click", close, true);
  });

  let element = $state<HTMLElement>();

  // 画面に近づいたものから読む。引用カードの中の投稿も、削除の依頼を確かめる（数は出さない）
  $effect(() => {
    const target = note;
    if (!element) return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      untrack(() => {
        requestInteractions(target);
        if (settings.showStatuses) requestStatuses([target.pubkey]);
      });
    }, { rootMargin: "600px 0px" });
    observer.observe(element);
    return () => observer.disconnect();
  });

  /** 投稿の下に並べるリアクション（自分のものは今の状態に合わせる）と、全部を出しているか。 */
  const MAX_CHIPS = 10;
  const tallies = $derived(settings.showReactions && count ? withOwnReaction(count.tallies, viewer.pubkey, actions.reactionTo(note.id)) : []);
  let allTallies = $state(false);
  /** 読めなかったカスタム絵文字の画像（代わりに :名前: を出す）。 */
  let brokenFaces = $state<string[]>([]);

  function reactWith(tally: ReactionTally) {
    const { content, emoji } = faceContent(tally.face);
    void actions.react(note, content, emoji);
  }

  const countLabel = (value: number) => {
    const label = compact(value);
    return label && count && !count.complete ? `≥${label}` : label;
  };

  /** 名前。ペットネーム（フォロー一覧の p タグの 4 つ目）を付けた人は「📛ペットネーム」（Android 版の NoteCell と同じ）。 */
  const nameOf = (pubkey: string) => {
    const petname = viewer.petnames.get(pubkey);
    return petname ? `📛${petname}` : displayName(pubkey);
  };
</script>

{#snippet entryItem(entry: MenuEntry)}
  <button type="button" role="menuitem" class:danger={entry.danger} disabled={entry.disabled} onclick={() => runEntry(entry)}>{entry.label}</button>
{/snippet}

{#snippet group(title: string, entries: MenuEntry[])}
  {#if entries.length === 1}{@render entryItem(entries[0])}
  {:else if entries.length > 1}<button type="button" role="menuitem" class="group-open" onclick={() => (moreGroup = title)}>{title}<Icon name="chevronRight" size={16} /></button>{/if}
{/snippet}

{#snippet moreMenu()}
  <span class="more-anchor" bind:this={moreAnchor}>
    <button type="button" class="action more" onclick={() => { moreOpen = !moreOpen; confirming = false; moreGroup = null; }} aria-label="投稿のその他操作" aria-haspopup="menu" aria-expanded={moreOpen} title="その他"><Icon name="moreHoriz" size={18} /></button>
    {#if moreOpen}
      <span class="menu more-menu" role="menu">
        {#if confirming}
          <span class="confirm">投稿を削除しますか？ 削除をリレーに依頼します。ほかのアプリやリレーには残ることがあります。</span>
          <button type="button" role="menuitem" class="danger" onclick={() => { moreOpen = false; confirming = false; void actions.deletePost(note); }}>削除する</button>
          <button type="button" role="menuitem" onclick={() => (confirming = false)}>やめる</button>
        {:else if moreGroup}
          {@const entries = moreGroup === "流れを見る" ? flowEntries() : moreGroup === "コピー・共有" ? copyEntries() : muteEntries()}
          <button type="button" role="menuitem" class="group-back" onclick={() => (moreGroup = null)}><Icon name="arrowBack" size={16} />{moreGroup}</button>
          {#each entries as entry (entry.label)}{@render entryItem(entry)}{/each}
        {:else}
          {@render group("流れを見る", flowEntries())}
          {@render group("コピー・共有", copyEntries())}
          {#if viewer.canSign && profiles.get(note.pubkey)?.profile.lud16}
            {@render entryItem({ label: "⚡ Zapを送る", run: () => (zapping = true) })}
          {/if}
          {#if viewer.canSign}
            {@const addressRef = note.kind >= 30000 && note.kind < 40000 ? address(note) : null}
            {@const bookmarked = viewer.bookmarks.has(note.id) || (!!addressRef && viewer.bookmarks.has(addressRef))}
            {@render entryItem({ label: bookmarked ? "ブックマークから外す" : "ブックマークに追加", disabled: lists.busy.has(10003), run: () => void (bookmarked ? lists.unbookmark({ id: note.id, address: addressRef }) : lists.bookmark({ id: note.id, address: addressRef })) })}
          {/if}
          {#if viewer.pubkey}
            {#each noteLinks() as link (link)}{@render entryItem({ label: `リンクをブックマーク（${hostOf(link)}）`, run: () => (bookmarkingLink = link) })}{/each}
          {/if}
          {@render group("ミュート", muteEntries())}
          <!-- ブロードキャスト: 署名済みのまま自分の書き込みリレーへ（ほかの人の投稿も。Android 版と同じ） -->
          {#if viewer.pubkey}{@render entryItem({ label: "ブロードキャスト（書き込みリレーへ送る）", run: () => void actions.broadcast(note) })}{/if}
          {#if viewer.canSign && !mine}{@render entryItem({ label: "通報", danger: true, run: () => (reporting = true) })}{/if}
          {#if viewer.canSign && mine && note.kind === 30023}
            <a role="menuitem" class="menu-link" href={writeHref(tagValue(note, "d") ?? "")} onclick={() => (moreOpen = false)}>この記事を編集</a>
          {/if}
          {#if viewer.canSign && mine}
            <button type="button" role="menuitem" class="danger" disabled={actions.busy.has(note.id)} onclick={() => (confirming = true)}>投稿を削除</button>
          {/if}
        {/if}
      </span>
    {/if}
  </span>
{/snippet}

{#snippet reactionChips()}
  {#if tallies.length > 0}
    <div class="tallies" aria-label="ついたリアクション">
      {#each allTallies ? tallies : tallies.slice(0, MAX_CHIPS) as tally (tally.key)}
        {@const mine = !!viewer.pubkey && tally.authors.includes(viewer.pubkey)}
        {@const label = tally.face.type === "image" ? `:${tally.face.shortcode}:` : tally.face.type === "text" ? tally.face.text : "♡"}
        {#if viewer.canSign}
          <button type="button" class="tally" class:mine disabled={actions.busy.has(note.id)} onclick={() => reactWith(tally)}
            title={mine ? "リアクションを取り消す" : "同じリアクションを送る"} aria-label="{label} {tally.authors.length} 人{mine ? "（自分も）" : ""}" aria-pressed={mine}>
            {@render face(tally)}<span>{compact(tally.authors.length)}</span>
          </button>
        {:else}
          <span class="tally" aria-label="{label} {tally.authors.length} 人">{@render face(tally)}<span>{compact(tally.authors.length)}</span></span>
        {/if}
      {/each}
      {#if tallies.length > MAX_CHIPS}
        <button type="button" class="tally more" onclick={() => (allTallies = !allTallies)}>{allTallies ? "たたむ" : `+${tallies.length - MAX_CHIPS}`}</button>
      {/if}
    </div>
  {/if}
{/snippet}

{#snippet face(tally: ReactionTally)}
  {#if tally.face.type === "image" && brokenFaces.includes(tally.face.url)}<span class="tally-code">:{tally.face.shortcode}:</span>
  {:else if tally.face.type === "image"}{@const url = tally.face.url}<img src={url} onerror={() => (brokenFaces = [...brokenFaces, url])} alt=":{tally.face.shortcode}:" title=":{tally.face.shortcode}:" referrerpolicy="no-referrer" loading="lazy" />
  {:else if tally.face.type === "text"}<span class="tally-text">{tally.face.text}</span>
  {:else}<Icon name="favorite" size={14} />{/if}
{/snippet}

{#snippet actionRow()}
  {#if viewer.canSign}
    {@const liked = actions.reactionTo(note.id)}
    {@const reposted = actions.repostOf(note.id)}
    {@const busy = actions.busy.has(note.id)}
    {@const shownReaction = liked ? reactionDisplay(liked) : reactionDisplay({ ...note, kind: 7, content: settings.oneTap.content, tags: settings.oneTap.emoji ? [["emoji", settings.oneTap.emoji.shortcode, settings.oneTap.emoji.url]] : [] })}
    <div class="actions" aria-label="操作">
      <button type="button" class="action" title="返信" aria-label="返信する（{count?.replies ?? 0} 件）" onclick={() => composer.show("reply", note)}>
        <Icon name="chatBubbleOutline" size={18} />{count ? countLabel(count.replies) : ""}
      </button>
      <button type="button" class="action" title="引用してタイムラインに投稿" aria-label="引用してタイムラインに投稿" onclick={() => composer.show("quote", note)}>
        <Icon name="formatQuote" size={18} />
      </button>
      <span class="menu-anchor">
        <button type="button" class="action" class:on={reposted} title="リポスト" aria-label="リポスト（{count?.reposts ?? 0} 件）" aria-haspopup="menu" aria-expanded={menuOpen} disabled={busy} onclick={() => (menuOpen = !menuOpen)}>
          <Icon name="repeat" size={18} />{count ? countLabel(count.reposts) : ""}
        </button>
        {#if menuOpen}
          <span class="menu" role="menu">
            <button type="button" role="menuitem" onclick={() => { menuOpen = false; void actions.toggleRepost(note); }}>{reposted ? "リポストを取り消す" : "リポスト"}</button>
            <button type="button" role="menuitem" onclick={() => { menuOpen = false; composer.show("quote", note); }}>引用</button>
          </span>
        {/if}
      </span>
      <button type="button" class="action" class:liked title={liked ? "リアクションを取り消す" : "1タップでリアクション"} aria-label="{liked ? "リアクションを取り消す" : "1タップでリアクション"}（{count?.reactions ?? 0} 件）" aria-pressed={!!liked} disabled={busy} onclick={oneTap}>
        {#if shownReaction.type === "image"}<img class="reaction" class:dim={!liked} src={shownReaction.url} alt=":{shownReaction.shortcode}:" referrerpolicy="no-referrer" />
        {:else if shownReaction.type === "text"}<span class="reaction" class:dim={!liked}>{shownReaction.text}</span>
        {:else}<Icon name={liked ? "favorite" : "favoriteBorder"} size={18} />{/if}{count ? countLabel(count.reactions) : ""}
      </button>
      <span class="menu-anchor picker-anchor">
        <button type="button" class="action" title="絵文字でリアクション" aria-label="絵文字でリアクション" aria-haspopup="dialog" aria-expanded={pickerOpen} disabled={busy} onclick={() => (pickerOpen = !pickerOpen)}>
          <Icon name="insertEmoticon" size={18} />
        </button>
        {#if pickerOpen}
          <EmojiPicker hiddenInput close={() => (pickerOpen = false)} pick={(content, emoji) => { pickerOpen = false; void actions.react(note, content, emoji); }} />
        {/if}
      </span>
      {@render moreMenu()}
    </div>
  {:else}
    <div class="actions" aria-label="反応">
      <span class="action" title="返信" aria-label="返信 {count?.replies ?? 0} 件"><Icon name="chatBubbleOutline" size={18} />{count ? countLabel(count.replies) : ""}</span>
      <span class="action" title="リポスト" aria-label="リポスト {count?.reposts ?? 0} 件"><Icon name="repeat" size={18} />{count ? countLabel(count.reposts) : ""}</span>
      <span class="action" title="リアクション" aria-label="リアクション {count?.reactions ?? 0} 件"><Icon name="favoriteBorder" size={18} />{count ? countLabel(count.reactions) : ""}</span>
      {@render moreMenu()}
    </div>
  {/if}
{/snippet}

{#snippet bodyParts()}
  {#if note.kind === 30023}
    <a class="article" {href}>
      {#if settings.showImages && tagValue(note, "image")}<img src={tagValue(note, "image")} alt="" loading="lazy" referrerpolicy="no-referrer" />{/if}
      <strong>{title ?? "（題名なし）"}</strong>
      {#if tagValue(note, "summary")}<span>{tagValue(note, "summary")}</span>{/if}
      <small>記事</small>
    </a>
  {:else if known}
    {#if title}<div class="title">{title}</div>{/if}
    {#if subject}<div class="title">{subject}</div>{/if}
    {#if body}
      <div class="body" class:clamped={long && !expanded}><Content text={body} {emojis} hidden emojiFrom={{ tags: note.tags, owner: note.pubkey }} /></div>
      {#if long}<button type="button" class="expand" onclick={() => (expanded = !expanded)}>{expanded ? "折りたたむ" : "続きを読む"}</button>{/if}
    {/if}
    {#if poll}<PollView {poll} />{/if}
    {#each quotes as q (q.id)}<QuoteCard id={q.id} relays={q.relays} author={q.author} />{/each}
    {#if ultra}
      {@const images = media.filter((item) => !item.video).length}
      {@const videos = media.length - images}
      {#if media.length > 0}<p class="ultra-media">{[images > 0 ? `画像 ${images} 枚` : "", videos > 0 ? `動画 ${videos} 本` : ""].filter(Boolean).join("・")}</p>{/if}
    {:else}
    {#if shownMedia.length > 0}<MediaGrid media={shownMedia} author={note.pubkey} />{/if}
    {#each embeds as embed (embed.src)}<EmbedView {embed} />{/each}
    {#if hiddenMedia > 0}<button type="button" class="expand" onclick={() => (mediaRevealed = true)}><Icon name="image" size={16} />画像・動画を表示（{hiddenMedia}）</button>{/if}
    {#if proxy}
      {#if proxy.url}<a class="proxy" href={proxy.url} target="_blank" rel="noopener noreferrer nofollow"><Icon name="public" size={13} />{proxy.label} からの投稿・元の投稿を開く</a>
      {:else}<span class="proxy"><Icon name="public" size={13} />{proxy.label} からの投稿</span>{/if}
    {/if}
    {/if}
  {:else}
    <!-- このアプリが描かない種類: タグから読めるものをカードに（Android 版の KindCardView） -->
    {@const card = kindCard(note.kind, note.tags, note.content)}
    {#if isEmptyCard(card)}
      <p class="muted">{kindLine(card)}</p>
    {:else}
      <div class="article kind-card" data-testid="kind-card">
        {#if settings.showImages && card.image}<img src={card.image} alt="" loading="lazy" referrerpolicy="no-referrer" />{/if}
        {#if card.title}<strong>{card.title}</strong>{/if}
        {#if card.summary}<span class="summary">{card.summary}</span>{/if}
        {#if !card.title && card.alt}<span>{card.alt}</span>{/if}
        {#each card.links as link (link)}<a class="kind-link" href={link} target="_blank" rel="noopener noreferrer nofollow">{new URL(link).host}</a>{/each}
        <small>{kindLabel(card)}</small>
      </div>
    {/if}
  {/if}
{/snippet}

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<article class:nested class:selected class:ultra class:tappable={!selected} bind:this={element} onclick={tapCard} use:longPress={ultra ? () => (sheetOpen = true) : null}>
  {#if repost}
    <div class="repost-row">
      <a class="repost" href={profileHref(repost.pubkey)}><Icon name="repeat" size={16} />{nameOf(repost.pubkey)} がリポスト</a>
      <a class="repost-after" href={aroundHref(repost.id, "author", repost.pubkey)} title="リポストした人のその後">その後</a>
      <!-- このリポストにリアクション・リポストする（Android 版の「〜がリポスト」の行と同じメニュー） -->
      <button type="button" class="repost-menu" onclick={() => openInteractionMenu(repost)} aria-label="{nameOf(repost.pubkey)} のリポストの操作" title="このリポストにリアクション・リポストする"><Icon name="moreHoriz" size={16} /></button>
    </div>
  {/if}
  {#if reaction}
    {@const reacted = reactionDisplay(reaction)}
    <a class="repost" href={profileHref(reaction.pubkey)}>
      {#if reacted.hidden}
        <HiddenMessage visible={reacted.type === "text" ? reacted.text : reacted.type === "image" ? `:${reacted.shortcode}:` : "❤️"} message={reacted.hidden} dialog>
          {#if reacted.type === "image"}<img class="reaction" src={reacted.url} alt=":{reacted.shortcode}:" referrerpolicy="no-referrer" />{:else if reacted.type === "text"}<span class="reaction">{reacted.text}</span>{:else}<Icon name="favorite" size={16} />{/if}
        </HiddenMessage>
      {:else if reacted.type === "image"}<PackEmoji class="reaction" shortcode={reacted.shortcode} url={reacted.url} tags={reaction.tags} owner={reaction.pubkey} />
      {:else if reacted.type === "text"}<span class="reaction">{reacted.text}</span>
      {:else}<Icon name="favorite" size={16} />{/if}{nameOf(reaction.pubkey)} がリアクション
    </a>
  {/if}
  {#if deleted}
    <div class="deleted" class:open={shown}>
      <span>削除が依頼された投稿です（リレーに残っています）</span>
      <button type="button" onclick={() => (shown = !shown)}>{shown ? "たたむ" : "表示する"}</button>
      {#if viewer.canSign && mine}<button type="button" disabled={actions.busy.has(note.id)} onclick={() => actions.deletePost(note)}>削除を再送</button>{/if}
    </div>
  {/if}
  {#if !deleted || shown}
  <div class="row">
    {#if !nested && settings.showAvatars}
      <a class="avatar" href={profileHref(note.pubkey)} aria-label={nameOf(note.pubkey)}>{#if ultra}<Avatar pubkey={note.pubkey} size={30} />{:else}<Avatar pubkey={note.pubkey} />{/if}</a>
    {/if}
    <div class="main">
      <header>
        {#if nested && settings.showAvatars}<Avatar pubkey={note.pubkey} size={20} />{/if}
        <a class="name" href={profileHref(note.pubkey)} data-profile-hover={note.pubkey}>{nameOf(note.pubkey)}</a>
        {#if username && !nested && !ultra}<span class="username">@{username}</span>{/if}
        <span class="spacer"></span>
        {#if client}<span class="client" title="投稿元のクライアント">{client}</span>{/if}
        <a class="time" {href} title={fullTime(note.created_at)}>{postTime(note.created_at, settings.timeDisplay, clock.now)}</a>
      </header>
      {#if status}
        <div class="status"><span class="mark">{status.type === "music" ? "♫" : "●"}</span><span class="text">{status.content}</span></div>
      {/if}
      {#if parentId && !nested && parentNote && isMuted(parentNote)}
        <!-- 返信元がミュートしている投稿なら、名前と本文を出さない（設定で「完全に隠す」なら行ごと出さない） -->
        {#if !settings.hideMuted}<div class="parent"><Icon name="reply" size={15} /><span class="parent-text"><span>{mutedLabel(parentNote)}への返信</span></span></div>{/if}
      {:else if parentId && !nested}
        {#if parentNote}
          <a class="parent" href={threadHref(parentNote.id, parentNote.pubkey)}>
            <Icon name="reply" size={15} />
            <!-- 返信元がセンシティブ（NIP-36）なら中身は出さない（開くといつもの「表示する」） -->
            <span class="parent-text"><strong>{nameOf(parentNote.pubkey)}</strong><span>{parentWarning && !settings.revealSensitive ? `センシティブな内容（${parentWarning}）` : visibleText(withoutMedia(parentNote.content, mediaOf(parentNote))).trim() || "メディア投稿"}</span></span>
          </a>
        {:else}
          <div class="parent">
            <Icon name="reply" size={15} />
            <span class="parent-text"><span>{parentState === "missing" ? "返信元が見つかりません" : parentState === "loading" ? "返信元を取得中…" : "返信元は未取得です"}</span></span>
            {#if parentState === "missing"}<button type="button" class="retry" onclick={retryParent}>再試行</button>{/if}
          </div>
        {/if}
      {:else if replyTo && viewer.mutedPubkeys.has(replyTo)}
        {#if !settings.hideMuted}<div class="reply-to"><Icon name="reply" size={15} />ミュートしているユーザーへの返信</div>{/if}
      {:else if replyTo}
        <div class="reply-to"><Icon name="reply" size={15} /><a href={profileHref(replyTo)}>@{nameOf(replyTo)}</a> への返信</div>
      {/if}

      {#if warning && !revealed && !settings.revealSensitive}
        <div class="warning">
          <div class="warning-head"><Icon name="visibilityOff" size={18} /><strong>センシティブな内容</strong></div>
          <p>{warning}</p>
          <button type="button" onclick={() => (revealed = true)}>表示する</button>
        </div>
      {:else}
        {@render bodyParts()}
      {/if}
      {#if !nested && !ultra}{@render reactionChips()}{@render actionRow()}{/if}
    </div>
  </div>
  {/if}
</article>

{#if sheetOpen}
  <NoteActionSheet {note} sections={sheetSections()} close={() => (sheetOpen = false)}
    zap={viewer.canSign && profiles.get(note.pubkey)?.profile.lud16 ? () => (zapping = true) : undefined} />
{/if}
{#if zapping}{#await import("./ZapDialog.svelte") then { default: ZapDialog }}<ZapDialog {note} close={() => (zapping = false)} />{/await}{/if}
{#if bookmarkingLink}{#await import("./LinkBookmarkDialog.svelte") then { default: LinkBookmarkDialog }}<LinkBookmarkDialog url={bookmarkingLink} from={note} close={() => (bookmarkingLink = null)} />{/await}{/if}
{#if reporting}{#await import("./ReportDialog.svelte") then { default: ReportDialog }}<ReportDialog target={{ note, pubkey: note.pubkey }} close={() => (reporting = false)} />{/await}{/if}

<dialog class="json" bind:this={jsonDialog} aria-label="イベントJSON">
  <div class="json-head">
    <strong>イベントJSON</strong>
    <button type="button" onclick={() => copy(JSON.stringify(note, null, 2), "イベントJSON")}>コピー</button>
    <button type="button" onclick={() => jsonDialog?.close()} aria-label="閉じる"><Icon name="close" size={18} /></button>
  </div>
  <pre>{JSON.stringify(note, null, 2)}</pre>
</dialog>

<style>
  /* 返信・引用・リポスト・リアクション・絵文字は左に寄せて並べ、「…」は右端に置く（利用者の要望、2026-10-24） */
  .actions {
    display: flex;
    gap: 4px;
    margin: 6px -6px -4px -6px;
  }
  .actions > .action {
    flex: 0 1 72px;
  }
  .action {
    flex: 1;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 28px;
    padding: 0 6px;
    color: var(--muted);
    font: inherit;
    font-size: 0.8em;
    background: none;
    border: none;
    border-radius: 999px;
  }
  button.action {
    cursor: pointer;
  }
  button.action:hover:not(:disabled) {
    background: var(--surface-low);
  }
  button.action:disabled {
    opacity: 0.5;
  }
  .action.on {
    color: var(--primary);
  }
  .action.liked {
    color: #e0245e;
  }
  .menu-anchor {
    position: relative;
    flex: 0 1 72px;
    display: flex;
  }
  .picker-anchor {
    flex: none;
  }
  .reaction {
    font-size: 1.15em;
    line-height: 1;
  }
  img.reaction,
  .repost :global(.pack-emoji img) {
    height: 18px;
    max-width: 36px;
    object-fit: contain;
  }
  .menu {
    position: absolute;
    top: 100%;
    left: 0;
    z-index: 15;
    display: flex;
    flex-direction: column;
    min-width: 160px;
    padding: 4px 0;
    background: var(--container);
    border: 1px solid var(--outline-variant);
    border-radius: 10px;
    box-shadow: 0 4px 12px rgb(0 0 0 / 0.15);
  }
  .menu button {
    font: inherit;
    font-size: 0.9em;
    text-align: left;
    padding: 8px 14px;
    color: var(--text);
    background: none;
    border: none;
    cursor: pointer;
  }
  .menu .menu-link {
    display: block;
    padding: 8px 14px;
    color: var(--text);
    text-decoration: none;
  }
  .menu button:hover {
    background: var(--surface-low);
  }
  .menu button:disabled {
    color: var(--outline);
    cursor: default;
  }
  .more-anchor {
    position: relative;
    flex: none;
    display: flex;
    margin-left: auto;
  }
  .action.more {
    flex: none;
  }
  .more-menu {
    left: auto;
    right: 0;
    min-width: 220px;
  }
  .menu .group-open,
  .menu .group-back {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .menu .group-back {
    justify-content: flex-start;
    font-weight: 600;
    border-bottom: 1px solid var(--outline-variant);
  }
  .menu .danger {
    color: #d33;
  }
  .confirm {
    padding: 8px 14px;
    font-size: 0.85em;
    color: var(--muted);
    max-width: 260px;
  }
  .deleted {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 12px;
    color: var(--muted);
    font-size: 0.9em;
  }
  .deleted.open {
    margin-bottom: 8px;
  }
  .deleted button {
    font: inherit;
    color: var(--primary);
    background: none;
    border: none;
    padding: 4px 0;
    cursor: pointer;
  }
  article {
    padding: 12px 16px;
    border-bottom: 1px solid var(--outline-variant);
  }
  /* 設定「投稿間隔をコンパクトにする」 */
  :global(:root.compact-posts) article:not(.nested) {
    padding-top: 8px;
    padding-bottom: 6px;
  }
  article.tappable {
    cursor: pointer;
  }
  /* 設定「超コンパクトモード」。長押しでメニューを出すので、文字の選択と iOS の長押しのメニューは出さない */
  article.ultra,
  :global(:root.compact-posts) article.ultra {
    padding-top: 6px;
    padding-bottom: 6px;
    -webkit-user-select: none;
    user-select: none;
    -webkit-touch-callout: none;
  }
  article.ultra .row {
    gap: 10px;
  }
  article.ultra .avatar {
    height: 30px;
  }
  article.ultra header {
    margin-bottom: 0;
  }
  .ultra-media {
    margin: 2px 0 0;
    font-size: 0.8em;
    color: var(--muted);
  }
  @media (hover: hover) {
    article.tappable:not(.nested):hover {
      background: color-mix(in srgb, var(--surface-low) 60%, transparent);
    }
  }
  article.selected {
    background: var(--surface-low);
  }
  article.nested {
    margin-top: 8px;
    padding: 8px 12px;
    border: 1px solid var(--outline-variant);
    border-radius: 12px;
    background: var(--surface-low);
    font-size: 0.95em;
  }
  .row {
    display: flex;
    gap: 12px;
  }
  .avatar {
    flex: none;
    height: 44px;
  }
  .main {
    flex: 1;
    min-width: 0;
  }
  header {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    margin-bottom: 2px;
  }
  .name {
    font-weight: 600;
    color: var(--text);
    text-decoration: none;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .time {
    flex: none;
    color: var(--muted);
    font-size: 0.78em;
    text-decoration: none;
  }
  .repost,
  .reply-to {
    display: flex;
    align-items: center;
    gap: 4px;
    color: var(--muted);
    font-size: 0.85em;
    margin-bottom: 4px;
    text-decoration: none;
  }
  .repost {
    padding-left: 28px;
  }
  .repost-row {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }
  .repost-row .repost {
    min-width: 0;
  }
  .repost-menu {
    display: grid;
    flex: none;
    place-items: center;
    align-self: center;
    width: 26px;
    height: 22px;
    padding: 0;
    color: var(--muted);
    background: none;
    border: none;
    border-radius: 11px;
    cursor: pointer;
  }
  .repost-menu:hover {
    background: var(--surface-low);
  }
  .repost-after {
    flex: none;
    color: var(--primary);
    font-size: 0.8em;
    text-decoration: none;
  }
  .reply-to a {
    color: var(--primary);
    text-decoration: none;
  }
  .title {
    font-weight: 600;
    margin-bottom: 4px;
  }
  .article {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-top: 4px;
    padding: 12px;
    border: 1px solid var(--outline-variant);
    border-radius: 12px;
    color: var(--text);
    text-decoration: none;
  }
  .article img {
    width: 100%;
    max-height: 200px;
    object-fit: cover;
    border-radius: 8px;
  }
  .article span {
    color: var(--muted);
    font-size: 0.9em;
  }
  .kind-card .summary {
    display: -webkit-box;
    overflow: hidden;
    -webkit-line-clamp: 4;
    line-clamp: 4;
    -webkit-box-orient: vertical;
    white-space: pre-wrap;
  }
  .kind-link {
    font-size: 0.85em;
    color: var(--primary);
    text-decoration: none;
  }
  .article small {
    color: var(--secondary);
  }
  .muted {
    color: var(--muted);
  }
  .username {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.75em;
    color: var(--muted);
  }
  .spacer {
    flex: 1;
  }
  .client {
    flex: none;
    max-width: 7em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.65em;
    color: color-mix(in srgb, var(--muted) 65%, transparent);
  }
  .status {
    display: flex;
    align-items: center;
    gap: 5px;
    margin-bottom: 3px;
    font-size: 0.78em;
    min-width: 0;
  }
  .status .mark {
    color: var(--primary);
    font-size: 0.85em;
  }
  .status .text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .parent {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 2px 0 6px;
    padding: 6px 9px;
    border-radius: 6px;
    background: var(--surface-low);
    color: var(--muted);
    font-size: 0.78em;
    text-decoration: none;
  }
  .parent-text {
    display: grid;
    flex: 1;
    min-width: 0;
  }
  .parent-text strong {
    color: var(--text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .parent-text span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .retry,
  .expand {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font: inherit;
    font-size: 0.85em;
    color: var(--primary);
    background: none;
    border: none;
    padding: 4px 0;
    cursor: pointer;
  }
  .body.clamped {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 8;
    line-clamp: 8;
    overflow: hidden;
  }
  .warning {
    margin: 4px 0;
    padding: 12px;
    border-radius: 12px;
    background: var(--surface-low);
    box-shadow: 0 1px 3px rgb(0 0 0 / 0.12);
  }
  .warning-head {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--muted);
  }
  .warning-head strong {
    color: var(--text);
  }
  .warning p {
    margin: 6px 0;
    font-size: 0.85em;
    color: var(--muted);
  }
  .warning button {
    display: block;
    margin-left: auto;
    font: inherit;
    color: var(--primary);
    background: none;
    border: none;
    cursor: pointer;
  }
  .proxy {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-top: 4px;
    font-size: 0.75em;
    color: var(--muted);
    text-decoration: none;
  }
  a.proxy {
    color: var(--primary);
  }
  .reaction.dim {
    opacity: 0.55;
    filter: grayscale(0.4);
  }
  .json {
    width: min(92vw, 640px);
    max-height: 80dvh;
    padding: 12px 16px;
    color: var(--text);
    background: var(--container);
    border: 1px solid var(--outline-variant);
    border-radius: 12px;
  }
  .json::backdrop {
    background: rgb(0 0 0 / 0.4);
  }
  .json-head {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .json-head strong {
    flex: 1;
  }
  .json-head button {
    display: inline-flex;
    align-items: center;
    font: inherit;
    font-size: 0.85em;
    color: var(--primary);
    background: none;
    border: 1px solid var(--outline-variant);
    border-radius: 999px;
    padding: 4px 12px;
    cursor: pointer;
  }
  .json pre {
    margin: 8px 0 0;
    max-height: 65dvh;
    overflow: auto;
    font-size: 0.8em;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  /* 投稿の下のリアクション（絵文字ごとの人数） */
  .tallies {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-top: 6px;
  }
  .tally {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 26px;
    padding: 0 8px;
    font: inherit;
    font-size: 0.75rem;
    color: var(--muted);
    background: var(--surface-low);
    border: 1px solid transparent;
    border-radius: 13px;
    line-height: 1;
  }
  button.tally {
    cursor: pointer;
  }
  button.tally:disabled {
    opacity: 0.6;
    cursor: default;
  }
  .tally.mine {
    color: var(--text);
    background: var(--secondary-container);
    border-color: var(--primary);
  }
  .tally img {
    height: 18px;
    max-width: 48px;
    object-fit: contain;
  }
  .tally :global(svg) {
    color: #e0457b;
  }
  .tally-code {
    max-width: 120px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tally-text {
    font-size: 0.95rem;
  }
  .tally.more {
    color: var(--primary);
    background: none;
  }
</style>
