/**
 * 画面全体を 1 色で見せる（設定の見た目「1 色で表示」）。色ごとに明るさ（0.299R + 0.587G + 0.114B）だけを残し、
 * 選んだ色の向きへ寄せる。寄せ方の倍率は明るさが 1 になるようにそろえる。Android 版の `domain/Monochrome.kt` と同じ式。
 */

/** "off"・"gray"・"#RRGGBB"。 */
export type MonochromeSetting = string;

export const MONOCHROME_OFF = "off";
export const MONOCHROME_GRAY = "gray";

/** 選べる色（値と名前）。ほかに好きな色を選べる。 */
export const MONOCHROME_PRESETS: [string, string][] = [
  [MONOCHROME_GRAY, "グレー"],
  ["#A0784A", "セピア"],
  ["#4A7FB5", "青"],
  ["#4E8F5E", "緑"],
  ["#D46A92", "ピンク"],
  ["#7B6BB0", "紫"],
];

/** 色をどれだけ選んだ色に寄せるか（0 はグレー、1 は選んだ色そのものの向き）。 */
const STRENGTH = 0.5;
/** 暗い色を選んだとき、1 つの成分だけが大きくなりすぎないように。 */
const MAX_DIRECTION = 2.5;

/** 設定の値を読む。オフなら null、グレーなら 0x808080、色なら 0xRRGGBB。 */
export function parseMonochrome(value: unknown): number | null {
  if (value === MONOCHROME_GRAY) return 0x808080;
  if (typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value)) return parseInt(value.slice(1), 16);
  return null;
}

export function luminance(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** 明るさにかける倍率（R・G・B）。明るさは 1 にそろえる。 */
export function monochromeGains(rgb: number): [number, number, number] {
  const channels = [(rgb >> 16) & 0xff, (rgb >> 8) & 0xff, rgb & 0xff].map((c) => c / 255);
  const light = luminance(channels[0], channels[1], channels[2]);
  if (light < 0.02) return [1, 1, 1];
  const k = channels.map((c) => 1 - STRENGTH + STRENGTH * Math.min(c / light, MAX_DIRECTION));
  const total = luminance(k[0], k[1], k[2]);
  return [k[0] / total, k[1] / total, k[2] / total];
}

/** SVG の feColorMatrix（type="matrix"）の values。 */
export function monochromeMatrix(rgb: number): string {
  const row = (gain: number) => [0.299 * gain, 0.587 * gain, 0.114 * gain, 0, 0];
  const [r, g, b] = monochromeGains(rgb);
  return [...row(r), ...row(g), ...row(b), 0, 0, 0, 1, 0].map((n) => Number(n.toFixed(4))).join(" ");
}

/** 1 つの色（0xRRGGBB）を 1 色にする。 */
export function applyMonochrome(color: number, rgb: number): number {
  const [kr, kg, kb] = monochromeGains(rgb);
  const light = luminance(((color >> 16) & 0xff) / 255, ((color >> 8) & 0xff) / 255, (color & 0xff) / 255);
  const channel = (gain: number) => Math.round(Math.max(0, Math.min(1, light * gain)) * 255);
  return (channel(kr) << 16) | (channel(kg) << 8) | channel(kb);
}
