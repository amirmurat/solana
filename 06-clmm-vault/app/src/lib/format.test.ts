import { describe, expect, it } from "vitest";
import { ago, shortAmount } from "./format";

const n = (s: string) => s.replace(/ /g, " ");

describe("shortAmount", () => {
  it("≥ 1 — два знака, вниз, с разрядами", () => {
    expect(n(shortAmount(1_234_567_891n, 6))).toBe("1 234.56");
    expect(shortAmount(98_776_748n, 6)).toBe("98.77");
    expect(shortAmount(99_000_000n, 6)).toBe("99");
  });
  it("< 1 — четыре знака, крошечное не превращается в 0", () => {
    expect(shortAmount(44_612n, 6)).toBe("0.0446");
    expect(shortAmount(1n, 6)).toBe("0.0001");
    expect(shortAmount(0n, 6)).toBe("0");
  });
  it("мало знаков после точки у токена", () => {
    expect(shortAmount(15n, 1)).toBe("1.5");
  });
});

describe("ago", () => {
  it("человеческое время", () => {
    expect(ago(1000, 1030)).toBe("только что");
    expect(ago(1000, 1000 + 125)).toBe("2 мин назад");
    expect(ago(1000, 1000 + 7200)).toBe("2 ч назад");
  });
});
