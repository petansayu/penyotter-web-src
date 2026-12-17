import { describe, expect, it } from "vitest";
import { applyMonochrome, luminance, MONOCHROME_PRESETS, monochromeGains, monochromeMatrix, parseMonochrome } from "./monochrome";

describe("1 色で表示", () => {
  it("設定の値を読む", () => {
    expect(parseMonochrome("off")).toBeNull();
    expect(parseMonochrome(undefined)).toBeNull();
    expect(parseMonochrome("#12345")).toBeNull();
    expect(parseMonochrome("gray")).toBe(0x808080);
    expect(parseMonochrome("#4a7fb5")).toBe(0x4a7fb5);
  });

  it("グレーは明るさだけを残す（Android 版と同じ値）", () => {
    expect(applyMonochrome(0xff0000, 0x808080)).toBe(0x4c4c4c);
    expect(monochromeMatrix(0x808080)).toBe("0.299 0.587 0.114 0 0 0.299 0.587 0.114 0 0 0.299 0.587 0.114 0 0 0 0 0 1 0");
  });

  it("どの色も明るさを変えず、2 回かけてもほぼ変わらない", () => {
    for (const [value] of MONOCHROME_PRESETS) {
      const rgb = parseMonochrome(value)!;
      const [r, g, b] = monochromeGains(rgb);
      expect(luminance(r, g, b)).toBeCloseTo(1, 3);
      for (const color of [0x336699, 0x808080, 0x202020, 0xe04080]) {
        const once = applyMonochrome(color, rgb);
        const twice = applyMonochrome(once, rgb);
        for (const shift of [16, 8, 0]) expect(Math.abs(((once >> shift) & 0xff) - ((twice >> shift) & 0xff))).toBeLessThanOrEqual(3);
      }
    }
  });

  it("選んだ色の向きへ寄る", () => {
    const blue = applyMonochrome(0x808080, 0x4a7fb5);
    expect(blue & 0xff).toBeGreaterThan((blue >> 16) & 0xff);
  });
});
