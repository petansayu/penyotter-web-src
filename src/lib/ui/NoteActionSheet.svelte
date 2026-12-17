<script lang="ts" module>
  export interface SheetEntry { label: string; run: () => void; disabled?: boolean; danger?: boolean; confirm?: string }
  export interface SheetSection { title?: string; entries: SheetEntry[] }
</script>

<script lang="ts">
  import { PALETTE } from "../domain/emojis";
  import { compact } from "../domain/interactions";
  import { withoutMedia, mediaOf } from "../domain/content";
  import { visibleText } from "../domain/hiddenMessages";
  import type { Event } from "../nostr/events";
  import { actions } from "../store/actions.svelte";
  import { composer } from "../store/composer.svelte";
  import { counts } from "../store/interactions.svelte";
  import { settings } from "../store/settings.svelte";
  import { viewer } from "../store/viewer.svelte";
  import EmojiPicker from "./EmojiPicker.svelte";
  import Icon from "./Icon.svelte";

  /** シートを body の直下へ移す（一覧はスワイプのための transform の中にあり、position: fixed が画面に付かないため）。 */
  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return { destroy: () => node.remove() };
  }

  /**
   * 超コンパクトモードで投稿を長押ししたときのシート（Android 版の NoteActionSheet）。上にリアクション（1 タップと
   * よく使うもの、＋でパレット）と返信・リポスト・引用・Zap、下に「…」と同じ項目を見出しごとに並べる。
   */
  let { note, sections, zap, close }: { note: Event; sections: SheetSection[]; zap?: () => void; close: () => void } = $props();

  const quickReactions = $derived.by(() => {
    const list: { content: string; emoji?: { shortcode: string; url: string } }[] = [{ content: settings.oneTap.content, emoji: settings.oneTap.emoji }];
    for (const item of [{ text: "+" }, ...PALETTE]) if (!list.some((c) => c.content === item.text)) list.push({ content: item.text });
    return list.slice(0, 6);
  });
  const reacted = $derived(actions.reactionTo(note.id));
  const reposted = $derived(actions.repostOf(note.id));
  const busy = $derived(actions.busy.has(note.id));
  const count = $derived(counts.get(note.id));
  const snippet = $derived(visibleText(withoutMedia(note.content, mediaOf(note))).replace(/\s+/g, " ").trim() || "（本文なし）");
  const countLine = $derived.by(() => {
    if (!count) return "";
    const more = count.complete ? "" : "+";
    return [
      count.replies > 0 ? `返信 ${compact(count.replies)}${more}` : "",
      count.reposts > 0 ? `リポスト ${compact(count.reposts)}${more}` : "",
      count.reactions > 0 ? `リアクション ${compact(count.reactions)}${more}` : "",
    ].filter(Boolean).join("・");
  });
  let palette = $state(false);
  /** 確かめ中の項目（削除など）。 */
  let confirming = $state<SheetEntry | null>(null);

  function act(run: () => void) {
    close();
    run();
  }
  function choose(entry: SheetEntry) {
    if (entry.confirm) confirming = entry;
    else act(entry.run);
  }

  // Esc で閉じる
  $effect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
</script>

{#if palette}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="sheet-back" use:portal onclick={close}>
    <div class="palette" onclick={(event) => event.stopPropagation()}>
      <EmojiPicker hiddenInput close={close} pick={(content, emoji) => act(() => void actions.react(note, content, emoji))} />
    </div>
  </div>
{:else}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="sheet-back" use:portal onclick={close}>
    <div class="sheet" role="menu" tabindex="-1" aria-label="投稿の操作" data-testid="note-action-sheet" onclick={(event) => event.stopPropagation()}>
      <p class="head">{snippet}</p>
      {#if countLine}<p class="counts">{countLine}</p>{/if}
      {#if confirming}
        {@const entry = confirming}
        <p class="confirm">{entry.confirm}</p>
        <button type="button" role="menuitem" class="danger" onclick={() => act(entry.run)}>{entry.label}</button>
        <button type="button" role="menuitem" onclick={() => (confirming = null)}>やめる</button>
      {:else}
        {#if viewer.canSign}
          <div class="quick" role="group" aria-label="リアクション">
            {#each quickReactions as choice (choice.content)}
              {@const chosen = reacted?.content === choice.content}
              <button type="button" class:chosen disabled={busy} onclick={() => act(() => void (chosen ? actions.unreact(note) : actions.react(note, choice.content, choice.emoji)))} aria-label="{choice.content === '+' ? 'いいね' : choice.content}でリアクション">
                {#if choice.emoji}<img src={choice.emoji.url} alt=":{choice.emoji.shortcode}:" referrerpolicy="no-referrer" />{:else if choice.content === "+"}♡{:else}{choice.content}{/if}
              </button>
            {/each}
            <button type="button" disabled={busy} onclick={() => (palette = true)} aria-label="絵文字を選んでリアクション"><Icon name="add" size={20} /></button>
          </div>
          {#if reacted}<button type="button" role="menuitem" onclick={() => act(() => void actions.unreact(note))}>リアクションを取り消す</button>{/if}
          <div class="shortcuts">
            <button type="button" onclick={() => act(() => composer.show("reply", note))}><Icon name="reply" size={20} />返信</button>
            <button type="button" class:on={reposted} disabled={busy} onclick={() => act(() => void actions.toggleRepost(note))}><Icon name="repeat" size={20} />{reposted ? "リポスト取消" : "リポスト"}</button>
            <button type="button" onclick={() => act(() => composer.show("quote", note))}><Icon name="formatQuote" size={20} />引用</button>
            {#if zap}{@const openZap = zap}<button type="button" onclick={() => act(openZap)}><Icon name="bolt" size={20} />Zap</button>{/if}
          </div>
        {/if}
        {#each sections as section, i (i)}
          {#if section.entries.length > 0}
            {#if section.title}<p class="section">{section.title}</p>{:else}<hr />{/if}
            {#each section.entries as entry (entry.label)}
              <button type="button" role="menuitem" class:danger={entry.danger} class:indent={!!section.title} disabled={entry.disabled} onclick={() => choose(entry)}>{entry.label}</button>
            {/each}
          {/if}
        {/each}
        <button type="button" class="cancel" onclick={close}>閉じる</button>
      {/if}
    </div>
  </div>
{/if}

<style>
  .sheet-back {
    position: fixed;
    inset: 0;
    z-index: 50;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    background: rgb(0 0 0 / 0.35);
    cursor: default;
  }
  .sheet {
    display: grid;
    width: min(100%, 480px);
    max-height: 85dvh;
    overflow-y: auto;
    padding: 8px 0 calc(8px + env(safe-area-inset-bottom));
    background: var(--container);
    border-radius: 16px 16px 0 0;
  }
  .head {
    margin: 6px 20px 2px;
    color: var(--muted);
    font-size: 0.85em;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .counts {
    margin: 0 20px 4px;
    color: var(--muted);
    font-size: 0.8em;
  }
  .quick {
    display: flex;
    gap: 4px;
    padding: 6px 12px;
    overflow-x: auto;
  }
  .quick button {
    display: grid;
    flex: none;
    place-items: center;
    width: 44px;
    height: 44px;
    padding: 0;
    font-size: 20px;
    color: var(--text);
    background: var(--surface-low);
    border: none;
    border-radius: 50%;
    cursor: pointer;
  }
  .quick img {
    height: 1.2em;
  }
  .quick button.chosen {
    background: var(--secondary-container);
  }
  .shortcuts {
    display: flex;
    gap: 6px;
    padding: 4px 12px 8px;
  }
  .shortcuts button {
    flex: 1;
    display: grid;
    justify-items: center;
    gap: 3px;
    padding: 10px 4px;
    font: inherit;
    font-size: 0.8em;
    color: var(--text);
    background: var(--surface-low);
    border: none;
    border-radius: 12px;
    cursor: pointer;
  }
  .shortcuts button.on {
    color: var(--primary);
    background: var(--secondary-container);
  }
  .section {
    margin: 10px 20px 2px;
    color: var(--primary);
    font-size: 0.8em;
    font-weight: 700;
  }
  hr {
    width: 100%;
    margin: 4px 0;
    border: none;
    border-top: 1px solid var(--outline-variant);
  }
  .sheet > button {
    display: flex;
    align-items: center;
    gap: 10px;
    font: inherit;
    text-align: left;
    padding: 12px 20px;
    color: var(--text);
    background: none;
    border: none;
    cursor: pointer;
  }
  .sheet > button.indent {
    padding-left: 36px;
  }
  .sheet > button:hover:not(:disabled) {
    background: var(--surface-low);
  }
  .sheet > button.danger {
    color: #d33;
  }
  .sheet .cancel {
    justify-content: center;
    color: var(--muted);
  }
  .confirm {
    margin: 8px 20px;
    font-size: 0.9em;
  }
  .palette {
    position: absolute;
    left: 50%;
    bottom: 0;
    width: min(100%, 420px);
    transform: translateX(-50%);
  }
  .palette :global(.picker) {
    position: static;
    width: 100%;
  }
</style>
