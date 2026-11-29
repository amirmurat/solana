// График CLMM (дизайн «Night Trading Desk»): пунктирная сетка, ось цены (лог. шкала, TOKEN_B за 1 TOKEN_A),
// блок ликвидности пула (админ кладёт её в setup-market: 0.5–2), жёлтый блок позиции vault, белая линия текущей цены.
// Занимает всю высоту карточки: SVG рисуется в реальный размер контейнера (ширина и высота),
// поэтому подписи не мельчают и под графиком не остаётся пустоты.
import { useLayoutEffect, useRef, useState } from "react";
import type { PositionView } from "../lib/market";

interface Props {
  price: number;
  position: PositionView | null;
  symbolA: string;
  symbolB: string;
  poolRange?: [number, number];
}

const TICKS = [0.25, 0.5, 0.8, 1, 1.25, 2, 4];
const fmt = (x: number) => (x >= 1 ? x.toFixed(2) : x.toFixed(3)).replace(/\.?0+$/, "");

export function RangeChart({ price, position, symbolA, symbolB, poolRange = [0.5, 2] }: Props) {
  const box = useRef<HTMLDivElement>(null);
  // до первого замера — небольшой размер; SVG всегда 100% контейнера, поэтому страницу не распирает
  const [size, setSize] = useState({ w: 320, h: 260 });
  // Замер: сразу при монтировании, на resize окна и через ResizeObserver (он не всегда срабатывает в фоновой вкладке)
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const next = { w: Math.max(300, Math.round(r.width)), h: Math.max(220, Math.round(r.height)) };
      setSize((s) => (s.w === next.w && s.h === next.h ? s : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  const { w: W, h: H } = size;

  const TOP = 36;
  const BASE = H - 36; // ось X
  const span = BASE - TOP;
  const lo = Math.min(poolRange[0], position?.priceLower ?? Infinity, price) * 0.8;
  const hi = Math.max(poolRange[1], position?.priceUpper ?? 0, price) * 1.25;
  const x = (p: number) => ((Math.log(p) - Math.log(lo)) / (Math.log(hi) - Math.log(lo))) * W;
  const px = x(price);
  const labelLeft = px > W - 160;
  const poolH = span * 0.38;
  const posH = span * 0.82;

  return (
    <div className="chart" ref={box}>
      <svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`Цена пула ${fmt(price)} ${symbolB} за 1 ${symbolA}. ${position ? `Позиция vault ${fmt(position.priceLower)}–${fmt(position.priceUpper)}, ${position.inRange ? "цена внутри" : "цена вне диапазона"}.` : "Позиции vault нет."}`}
      >
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} className="grid" x1={0} x2={W} y1={TOP + span * f} y2={TOP + span * f} />
        ))}
        <rect className="pool" x={x(poolRange[0])} y={BASE - poolH} width={x(poolRange[1]) - x(poolRange[0])} height={poolH} />
        <text className="lbl" x={x(poolRange[0]) + 10} y={BASE - poolH + 20}>Ликвидность пула</text>

        {position ? (
          <>
            <rect
              className={position.inRange ? "pos" : "pos-out"}
              x={x(position.priceLower)}
              y={BASE - posH}
              width={Math.max(2, x(position.priceUpper) - x(position.priceLower))}
              height={posH}
            />
            <text className={position.inRange ? "lbl-pos" : "lbl-pos-out"} x={x(position.priceLower) + 10} y={BASE - posH + 20}>
              Vault {fmt(position.priceLower)}–{fmt(position.priceUpper)}
            </text>
          </>
        ) : (
          <text className="lbl-empty" x={12} y={TOP + 4}>Позиции vault нет — все токены лежат в vault</text>
        )}

        <line className="axis" x1={0} x2={W} y1={BASE} y2={BASE} />
        {TICKS.filter((t) => t > lo && t < hi).map((t) => (
          <g key={t}>
            <line className="axis" x1={x(t)} x2={x(t)} y1={BASE} y2={BASE + 5} />
            <text className="lbl" x={x(t)} y={BASE + 20} textAnchor="middle">{fmt(t)}</text>
          </g>
        ))}

        <line className="price" x1={px} x2={px} y1={TOP + 24} y2={BASE} />
        <circle className="price-dot" cx={px} cy={TOP + 24} r={4} />
        <text className="lbl-price" x={labelLeft ? px - 10 : px + 10} y={TOP + 28} textAnchor={labelLeft ? "end" : "start"}>
          цена {fmt(price)} {symbolB}
        </text>
      </svg>
    </div>
  );
}
