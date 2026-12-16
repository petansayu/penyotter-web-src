/**
 * スマホ（狭い画面）のカラム表示（`ui/CompactDeck.svelte`、Web 版だけ）で、今見ている列を決める。
 */

/** 横に送った量から、吸着して止まった列の番号（0 から count - 1）。 */
export function compactIndexAt(scrollLeft: number, width: number, count: number): number {
  if (count <= 0 || width <= 0) return 0;
  return Math.max(0, Math.min(count - 1, Math.round(scrollLeft / width)));
}

const key = (pubkey: string | null) => `deck-compact-active.${pubkey ?? ""}`;

/** 前に見ていた列の番号（このブラウザだけ）。なければ 0。 */
export function readCompactActive(pubkey: string | null): number {
  try {
    const value = Number(localStorage.getItem(key(pubkey)));
    return Number.isInteger(value) && value >= 0 && value < 100 ? value : 0;
  } catch {
    return 0;
  }
}

export function saveCompactActive(pubkey: string | null, index: number) {
  try {
    localStorage.setItem(key(pubkey), String(index));
  } catch {
    // 覚えられなくても、この間は使える
  }
}
