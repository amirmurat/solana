// График CLMM (дизайн «Night Trading Desk»): пунктирная сетка, ось цены (лог. шкала, TOKEN_B за 1 TOKEN_A),
// блок ликвидности пула (админ кладёт её в setup-market: 0.5–2), жёлтый блок позиции vault, белая линия текущей цены.
// Рисуется в реальную ширину контейнера, чтобы подписи не мельчали на телефоне.
import { useEffect, useRef, useState } from "react";
import type { PositionView } from "../lib/market";

interface Props {
  price: number;
  position: PositionView | null;
  symbolA: string;
  symbolB: string;
  poolRange?: [number, number];
}

const H = 280;
const BASE = 240;
const TICKS = [0.25, 0.5, 0.8, 1, 1.25, 2, 4];
const fmt = (x: number) => (x >= 1 ? x.toFixed(2) : x.toFixed(3)).replace(/\.?0+$/, "");

export function RangeChart({ price, position, symbolA, symbolB, poolRange = [0.5, 2] }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(800);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(300, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const lo = Math.min(poolRange[0], position?.priceLower ?? Infinity, price) * 0.8;
  const hi = Math.max(poolRange[1], position?.priceUpper ?? 0, price) * 1.25;
  const x = (p: number) => ((Math.log(p) - Math.log(lo)) / (Math.log(hi) - Math.log(lo))) * W;
  const px = x(price);
  const labelLeft = px > W - 140;

  return (
    <div className="chart" ref={box}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Цена пула ${fmt(price)} ${symbolB} за 1 ${symbolA}. ${position ? `Позиция vault ${fmt(position.priceLower)}–${fmt(position.priceUpper)}, ${position.inRange ? "цена внутри" : "цена вне диапазона"}.` : "Позиции vault нет."}`}
      >
        {[70, 140, 210].map((y) => (
          <line key={y} className="grid" x1={0} x2={W} y1={y} y2={y} />
        ))}
        <rect className="pool" x={x(poolRange[0])} y={BASE - 80} width={x(poolRange[1]) - x(poolRange[0])} height={80} />
        <text className="lbl" x={x(poolRange[0]) + 10} y={BASE - 60}>Пул</text>

        {position && (
          <>
            <rect
              className={position.inRange ? "pos" : "pos-out"}
              x={x(position.priceLower)}
              y={BASE - 170}
              width={Math.max(2, x(position.priceUpper) - x(position.priceLower))}
              height={170}
            />
            <text className="lbl-pos" x={x(position.priceLower) + 10} y={BASE - 150}>
              Vault {fmt(position.priceLower)}–{fmt(position.priceUpper)}
            </text>
          </>
        )}

        <line className="axis" x1={0} x2={W} y1={BASE} y2={BASE} />
        {TICKS.filter((t) => t > lo && t < hi).map((t) => (
          <g key={t}>
            <line className="axis" x1={x(t)} x2={x(t)} y1={BASE} y2={BASE + 5} />
            <text className="lbl" x={x(t)} y={BASE + 20} textAnchor="middle">{fmt(t)}</text>
          </g>
        ))}

        <line className="price" x1={px} x2={px} y1={40} y2={BASE} />
        <circle className="price-dot" cx={px} cy={40} r={4} />
        <text className="lbl-price" x={labelLeft ? px - 10 : px + 10} y={44} textAnchor={labelLeft ? "end" : "start"}>
          {fmt(price)} {symbolB}
        </text>
      </svg>
    </div>
  );
}
