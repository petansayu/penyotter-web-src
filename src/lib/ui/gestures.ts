/**
 * スマホでの指の操作（1 列の画面）。Android 版と同じく、左右のスワイプで隣のタブへ（端でループ）、いちばん上で
 * 下に引っぱって離すと読み直す（PullToRefreshBox）。dragging と released を渡すと、横に払う間は画面が指に付いて動き、
 * 離したところで隣へ移るか戻るかを決める（Web 版だけ。渡さなければ、離したときに速さと距離だけで決める）。
 */

export interface GestureHandlers {
  /** 左右のスワイプ。-1 は前（右へスワイプ）、1 は次（左へスワイプ）。 */
  swipe(direction: -1 | 1): void;
  /** 引っぱって更新できる画面か。 */
  canPull(): boolean;
  pull(): Promise<void> | void;
  /** 引っぱっている距離（0 で隠す）。 */
  pulling(distance: number, ready: boolean): void;
  /** 今、横に払えるか（払える画面で、投稿欄を開いていない）。 */
  canSwipe?(): boolean;
  /** 横に払っている間、指が始めから横に動いた距離（右が正）。 */
  dragging?(dx: number): void;
  /** 横に払って離した。dx は動いた距離、velocity は離す直前の速さ（ピクセル／ミリ秒、右が正）。 */
  released?(dx: number, velocity: number): void;
}

/** 横に払うと決めるまでの距離。 */
const DRAG_START = 10;

const SWIPE_DISTANCE = 70;
const SWIPE_TIME = 700;
export const PULL_READY = 110;

/** 横にスクロールできる場所や、入力・ダイアログの中では、スワイプしない。 */
function blocksSwipe(target: Element | null): boolean {
  if (!target || target.closest("input, textarea, select, dialog, [contenteditable], [data-no-swipe]")) return true;
  for (let node: Element | null = target; node && node !== document.body; node = node.parentElement) {
    const style = getComputedStyle(node);
    if ((style.overflowX === "auto" || style.overflowX === "scroll") && node.scrollWidth > node.clientWidth) return true;
  }
  return false;
}

/** スワイプ・引っぱりのすぐ後に来るクリック（指を離した場所のカードを開いてしまう）を捨てる。 */
function swallowClick() {
  const swallow = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener("click", swallow, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 400);
}

export function attachGestures(element: HTMLElement, handlers: GestureHandlers): () => void {
  let startX = 0;
  let startY = 0;
  let startTime = 0;
  let tracking = false;
  let pullStart: number | null = null;
  let distance = 0;
  /** 横に払っているか（null はまだ決めていない）。 */
  let horizontal: boolean | null = null;
  let lastX = 0;
  let lastTime = 0;
  let velocity = 0;

  const start = (event: TouchEvent) => {
    if (event.touches.length !== 1) {
      tracking = false;
      return;
    }
    const touch = event.touches[0];
    startX = touch.clientX;
    startY = touch.clientY;
    startTime = Date.now();
    tracking = !blocksSwipe(event.target as Element | null);
    pullStart = window.scrollY <= 0 && handlers.canPull() ? touch.clientY : null;
    distance = 0;
    horizontal = null;
    lastX = touch.clientX;
    lastTime = startTime;
    velocity = 0;
  };

  const move = (event: TouchEvent) => {
    if (event.touches.length !== 1) return;
    const touch = event.touches[0];
    if (tracking && handlers.dragging && distance === 0) {
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      if (horizontal === null && (Math.abs(dx) > DRAG_START || Math.abs(dy) > DRAG_START)) {
        horizontal = Math.abs(dx) > Math.abs(dy) * 1.5 && (handlers.canSwipe?.() ?? true);
      }
      if (horizontal) {
        const now = Date.now();
        if (now > lastTime) velocity = (touch.clientX - lastX) / (now - lastTime);
        lastX = touch.clientX;
        lastTime = now;
        handlers.dragging(dx);
        return;
      }
    }
    if (pullStart === null) return;
    const dy = touch.clientY - pullStart;
    // 横に動かしているときと、上に戻したときは引っぱりにしない
    if (dy <= 0 || Math.abs(touch.clientX - startX) > dy || window.scrollY > 0) {
      if (distance > 0) handlers.pulling(0, false);
      distance = 0;
      return;
    }
    distance = dy;
    handlers.pulling(Math.min(dy / 2, 80), dy >= PULL_READY);
  };

  const end = (event: TouchEvent) => {
    const touch = event.changedTouches[0];
    if (pullStart !== null && distance > 0) {
      const ready = distance >= PULL_READY;
      handlers.pulling(0, false);
      pullStart = null;
      distance = 0;
      swallowClick();
      if (ready) void handlers.pull();
      return;
    }
    pullStart = null;
    if (!tracking || !touch) return;
    tracking = false;
    if (handlers.released) {
      if (horizontal) {
        swallowClick();
        handlers.released(touch.clientX - startX, Date.now() - lastTime > 100 ? 0 : velocity);
      }
      horizontal = null;
      return;
    }
    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;
    if (Date.now() - startTime > SWIPE_TIME || Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) < Math.abs(dy) * 2) return;
    swallowClick();
    handlers.swipe(dx < 0 ? 1 : -1);
  };

  element.addEventListener("touchstart", start, { passive: true });
  element.addEventListener("touchmove", move, { passive: true });
  element.addEventListener("touchend", end, { passive: true });
  element.addEventListener("touchcancel", end, { passive: true });
  return () => {
    element.removeEventListener("touchstart", start);
    element.removeEventListener("touchmove", move);
    element.removeEventListener("touchend", end);
    element.removeEventListener("touchcancel", end);
  };
}

/**
 * 横に払って離したとき、隣へ移るか。画面の幅の 4 分の 1 より動かしたか、ある程度動かして速く払ったら、その向きへ
 * （1 は次、-1 は前）。0 は元に戻す。
 */
export function swipeDecision(dx: number, velocity: number, width: number): -1 | 0 | 1 {
  const far = Math.abs(dx) > width / 4;
  const flick = Math.abs(dx) > 30 && Math.abs(velocity) > 0.4 && Math.sign(velocity) === Math.sign(dx);
  if (!far && !flick) return 0;
  return dx < 0 ? 1 : -1;
}

/** タブの並び（Android 版の下のタブと同じく、端でループ）で、隣の番号。 */
export const neighbor = (index: number, direction: -1 | 1, count: number) => (index + direction + count) % count;
