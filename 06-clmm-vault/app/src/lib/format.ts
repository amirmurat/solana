// Числа для экрана (и проектора): коротко и читаемо. Точное значение — formatAmount (в подсказке).
//   1234.567891 → «1 234.57»,  0.044612 → «0.0446»,  0 → «0»
// Только bigint: округляем вниз, как контракт, — на экране никогда не больше, чем есть.
import { formatAmount } from "./amount";

export function shortAmount(raw: bigint, decimals: number): string {
  const base = 10n ** BigInt(decimals);
  const neg = raw < 0n;
  const abs = neg ? -raw : raw;
  const keep = abs >= base ? 2 : 4; // ≥ 1 — два знака; меньше 1 — четыре, чтобы комиссии не превращались в 0
  const digits = Math.min(keep, decimals);
  const unit = 10n ** BigInt(decimals - digits);
  const cut = abs / unit; // округление вниз
  const whole = cut / 10n ** BigInt(digits);
  let fraction = (cut % 10n ** BigInt(digits)).toString().padStart(digits, "0").replace(/0+$/, "");
  if (abs > 0n && whole === 0n && !fraction) fraction = "0".repeat(digits - 1) + "1"; // «< 0.0001» не показываем как 0
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return (neg ? "−" : "") + grouped + (fraction ? "." + fraction : "");
}

/** Для узких ячеек: от 100 000 — «989.13K», от миллиона — «1.25M» (вниз, как контракт). */
export function compactAmount(raw: bigint, decimals: number): string {
  const whole = raw / 10n ** BigInt(decimals);
  const cut = (value: bigint, div: bigint, suffix: string) => {
    const hundredths = (value * 100n) / div; // два знака, округление вниз
    const s = `${hundredths / 100n}.${(hundredths % 100n).toString().padStart(2, "0")}`.replace(/\.?0+$/, "");
    return s + suffix;
  };
  if (whole >= 1_000_000n) return cut(whole, 1_000_000n, "M");
  if (whole >= 100_000n) return cut(whole, 1_000n, "K");
  return shortAmount(raw, decimals);
}

/** Короткое значение + точное (для title). */
export const amountPair = (raw: bigint, decimals: number) => ({
  short: shortAmount(raw, decimals),
  exact: formatAmount(raw, decimals),
});

/** «4SxV…5ZN» */
export const shortKey = (key: string) => `${key.slice(0, 4)}…${key.slice(-4)}`;

/** «2 мин назад» */
export function ago(unixSeconds: number, now = Date.now() / 1000): string {
  const s = Math.max(0, Math.round(now - unixSeconds));
  if (s < 60) return "только что";
  if (s < 3600) return `${Math.floor(s / 60)} мин назад`;
  if (s < 86_400) return `${Math.floor(s / 3600)} ч назад`;
  return `${Math.floor(s / 86_400)} дн назад`;
}
