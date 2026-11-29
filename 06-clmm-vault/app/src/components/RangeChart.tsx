// График CLMM: где сейчас цена пула и в каком диапазоне стоит ликвидность vault.
// Шкала цены логарифмическая (TOKEN_B за 1 TOKEN_A): ×2 и ÷2 от 1 выглядят симметрично, как тики Raydium.
// Серый блок — ликвидность админа, которую setup-market кладёт в пул (0.5–2); оранжевый — позиция vault.
// Высота блоков условная: показывает, что у vault ликвидность сконцентрирована в узком диапазоне.
import { useEffect, useRef, useState } from "react";
import type { PositionView } from "../lib/market";

interface Props {
  price: number;
  position: PositionView | null;
  symbolA: string;
  symbolB: string;
  poolRange?: [number, number];
}

const H = 260;
const PAD_X = 12;
const BASE = 214; // ось X
const TICKS = [0.25, 0.5, 0.8, 1, 1.25, 2, 4];

const fmt = (x: number) => (x >= 10 ? x.toFixed(1) : x >= 1 ? x.toFixed(2) : x.toFixed(3)).replace(/\.?0+$/, "");

export function RangeChart({ price, position, symbolA, symbolB, poolRange = [0.5, 2] }: Props) {
  // Рисуем в реальную ширину контейнера: подписи остаются 12–13px и на телефоне, и на проекторе
  const box = useRef<HTMLElement>(null);
  const [W, setW] = useState(600);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(300, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const lo = Math.min(poolRange[0], position?.priceLower ?? Infinity, price) * 0.78;
  const hi = Math.max(poolRange[1], position?.priceUpper ?? 0, price) * 1.28;
  const x = (p: number) => PAD_X + ((Math.log(p) - Math.log(lo)) / (Math.log(hi) - Math.log(lo))) * (W - 2 * PAD_X);
  const px = x(price);
  const priceLeft = px > W - 150; // подпись цены — с той стороны, где есть место

  return (
    <figure className="chart" style={{ margin: 0 }} ref={box}>
      <figcaption>
        <span>
          Ликвидность пула Raydium, цена <b>{symbolB}</b> за 1 {symbolA}
        </span>
        <span className="mono">лог. шкала</span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Цена пула ${fmt(price)}. ${position ? `Позиция vault ${fmt(position.priceLower)}–${fmt(position.priceUpper)}, ${position.inRange ? "цена внутри диапазона" : "цена вне диапазона"}.` : "Позиции vault нет."}`}>
        {/* ликвидность пула (админ) */}
        <rect className="pool" x={x(poolRange[0])} y={BASE - 56} width={x(poolRange[1]) - x(poolRange[0])} height={56} />
        <text className="label-muted" x={x(poolRange[0]) + 8} y={BASE - 40}>ликвидность пула</text>

        {/* позиция vault */}
        {position && (
          <>
            <rect
              className={position.inRange ? "pos" : "pos-out"}
              x={x(position.priceLower)}
              y={BASE - 128}
              width={Math.max(2, x(position.priceUpper) - x(position.priceLower))}
              height={128}
            />
            <text className="label-accent" x={x(position.priceLower)} y={BASE - 136}>
              позиция vault · {fmt(position.priceLower)}–{fmt(position.priceUpper)}
            </text>
          </>
        )}
        {!position && (
          <text className="label-muted" x={PAD_X} y={34}>
            Позиции vault в пуле нет — все токены лежат в vault.
          </text>
        )}

        {/* ось и тики */}
        <line className="axis" x1={PAD_X} x2={W - PAD_X} y1={BASE} y2={BASE} />
        {TICKS.filter((t) => t > lo && t < hi).map((t) => (
          <g key={t}>
            <line className="tick" x1={x(t)} x2={x(t)} y1={BASE} y2={BASE + 6} />
            <text className="tick-label" x={x(t)} y={BASE + 22} textAnchor="middle">
              {fmt(t)}
            </text>
          </g>
        ))}

        {/* текущая цена */}
        <line className="price" x1={px} x2={px} y1={48} y2={BASE} />
        <circle cx={px} cy={48} r={3.5} fill="var(--ink)" />
        <text className="label" x={priceLeft ? px - 8 : px + 8} y={52} textAnchor={priceLeft ? "end" : "start"}>
          цена {fmt(price)}
        </text>
      </svg>
      <div className="legend" aria-hidden>
        <span><i className="l-price" />текущая цена</span>
        <span><i className="l-pos" />позиция vault</span>
        <span><i className="l-pool" />остальная ликвидность</span>
      </div>
    </figure>
  );
}
