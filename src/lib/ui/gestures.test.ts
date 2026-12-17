import { describe, expect, it } from "vitest";
import { neighbor, swipeDecision } from "./gestures";

describe("swipeDecision", () => {
  it("4 分の 1 より動かしたら、その向きへ", () => {
    expect(swipeDecision(-120, 0, 400)).toBe(1);
    expect(swipeDecision(120, 0, 400)).toBe(-1);
    expect(swipeDecision(-90, 0, 400)).toBe(0);
  });

  it("少しでも速く払ったら移る。逆向きに戻しながら離したら戻す", () => {
    expect(swipeDecision(-40, -0.8, 400)).toBe(1);
    expect(swipeDecision(-20, -0.8, 400)).toBe(0);
    expect(swipeDecision(-60, 0.8, 400)).toBe(0);
  });

  it("隣は端でループ", () => {
    expect(neighbor(0, -1, 4)).toBe(3);
    expect(neighbor(3, 1, 4)).toBe(0);
  });
});
