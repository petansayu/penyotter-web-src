import { describe, expect, it } from "vitest";
import { compactIndexAt } from "./compactDeck";

describe("compactIndexAt", () => {
  it("rounds to the column the strip snapped to", () => {
    expect(compactIndexAt(0, 400, 3)).toBe(0);
    expect(compactIndexAt(390, 400, 3)).toBe(1);
    expect(compactIndexAt(610, 400, 3)).toBe(2);
  });
  it("stays within the columns", () => {
    expect(compactIndexAt(5000, 400, 3)).toBe(2);
    expect(compactIndexAt(-30, 400, 3)).toBe(0);
    expect(compactIndexAt(100, 0, 3)).toBe(0);
    expect(compactIndexAt(100, 400, 0)).toBe(0);
  });
});
