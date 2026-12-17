/**
 * 長押し（タッチ・ペンで 0.5 秒押し続ける）と右クリック（contextmenu）で run を呼ぶ Svelte のアクション。
 * 超コンパクトモードの投稿のメニューに使う。指が 10px 以上動いたら（スクロール）やめる。
 * 長押しのあとに来るクリックは捨てる（投稿の詳細が開かないように）。
 */
export const LONG_PRESS_MS = 500;
const MOVE_LIMIT = 10;

export function longPress(node: HTMLElement, run: (() => void) | null) {
  let action = run;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let start: { x: number; y: number } | null = null;

  const cancel = () => {
    clearTimeout(timer);
    timer = undefined;
    start = null;
  };
  /** 長押しのすぐあとのクリックを 1 回だけ捨てる。 */
  const swallowClick = () => {
    const swallow = (event: MouseEvent) => {
      event.stopPropagation();
      event.preventDefault();
    };
    window.addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 600);
  };
  const fire = () => {
    cancel();
    if (!action) return;
    navigator.vibrate?.(10);
    swallowClick();
    action();
  };
  const down = (event: PointerEvent) => {
    if (!action || event.pointerType === "mouse" || !event.isPrimary) return;
    // 中のボタンやリンクの長押しは、それぞれのもの
    if ((event.target as Element).closest("button, a, input, textarea, video, [data-no-long-press]")) return;
    start = { x: event.clientX, y: event.clientY };
    clearTimeout(timer);
    timer = setTimeout(fire, LONG_PRESS_MS);
  };
  const move = (event: PointerEvent) => {
    if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > MOVE_LIMIT) cancel();
  };
  const menu = (event: MouseEvent) => {
    if (!action) return;
    if ((event.target as Element).closest("a, input, textarea, video, img")) return;
    // タッチの長押しでも contextmenu が来るブラウザがある。タイマーより先に来たらこちらで開く
    event.preventDefault();
    if (timer !== undefined || event.button === 2 || (event as PointerEvent).pointerType !== "touch") {
      cancel();
      action();
    }
  };

  node.addEventListener("pointerdown", down);
  node.addEventListener("pointermove", move);
  node.addEventListener("pointerup", cancel);
  node.addEventListener("pointercancel", cancel);
  node.addEventListener("pointerleave", cancel);
  node.addEventListener("contextmenu", menu);
  return {
    update(next: (() => void) | null) {
      action = next;
      if (!next) cancel();
    },
    destroy() {
      cancel();
      node.removeEventListener("pointerdown", down);
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerup", cancel);
      node.removeEventListener("pointercancel", cancel);
      node.removeEventListener("pointerleave", cancel);
      node.removeEventListener("contextmenu", menu);
    },
  };
}
