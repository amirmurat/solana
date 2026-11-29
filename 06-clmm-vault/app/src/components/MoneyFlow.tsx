// Дизайн «Night Trading Desk» (Superdesign, вариант Б): полоса с суммой vault и ценой доли,
// карточка «Ликвидность пула» с графиком CLMM и строка пути денег 01 → 02 → 03.
import type { VaultView } from "../lib/client";
import { amountPair } from "../lib/format";
import { sharePrice } from "../lib/math";
import type { MarketView } from "../lib/market";
import { RangeChart } from "./RangeChart";

interface Base {
  vault: VaultView;
  market: MarketView | null;
  marketError: string;
  hasMarket: boolean;
  symbolA: string;
  symbolB: string;
}

function Amount({ raw, dec }: { raw: bigint; dec: number }) {
  const a = amountPair(raw, dec);
  return <span title={a.exact}>{a.short}</span>;
}

function stateOf(v: VaultView) {
  if (v.inMarket) return { cls: "market", text: "Деньги в рынке" };
  if (v.paused) return { cls: "paused", text: "Пауза" };
  return { cls: "ok", text: "Обычный режим" };
}

/** Полоса над сеткой: статус, сумма vault (главная цифра) и цена доли справа. */
export function HeroStrip({ vault: v, market: m, symbolA }: Base) {
  const dec = v.decimals;
  const s = stateOf(v);
  const fees = m && m.totalFeesA + m.totalFeesB > 0n;
  return (
    <section className="hero-strip" aria-label="Состояние vault">
      <div>
        <div className={`status ${s.cls}`} role="status">
          <span className="dot" aria-hidden />
          {s.text}
        </div>
        <div className="hero-total">
          <span className="mono"><Amount raw={v.totalTokens} dec={dec} /></span>
          <span className="hero-unit">{symbolA}</span>
        </div>
      </div>
      <div className="hero-side">
        {fees && (
          <div className="hero-kv">
            <div className="k">Заработано в пуле</div>
            <div className="v mono">
              <Amount raw={m!.totalFeesA} dec={dec} /> <span className="u">A</span> · <Amount raw={m!.totalFeesB} dec={dec} /> <span className="u">B</span>
            </div>
          </div>
        )}
        <div className="hero-kv">
          <div className="k">Цена доли</div>
          <div className="v mono big">
            <Amount raw={sharePrice(v.totalTokens, v.totalShares, dec)} dec={dec} /> <span className="u">{symbolA}</span>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Карточка с графиком ликвидности пула и легендой. */
export function ChartCard({ market: m, marketError, hasMarket, symbolA, symbolB }: Base) {
  return (
    <section className="panel" aria-labelledby="chart-title">
      <div className="panel-head">
        <h2 id="chart-title">Ликвидность пула</h2>
        <div className="legend" aria-hidden>
          <span><i className="l-pos" />Позиция vault</span>
          <span><i className="l-pool" />Ликвидность пула</span>
          <span><i className="l-price" />Текущая цена</span>
        </div>
      </div>
      {!hasMarket ? (
        <p className="muted">Пул Raydium не подключён к этому vault.</p>
      ) : m ? (
        <RangeChart price={m.price} position={m.position} symbolA={symbolA} symbolB={symbolB} />
      ) : marketError ? (
        <p className="bad">{marketError}</p>
      ) : (
        <div className="skeleton" style={{ height: 260 }} aria-label="Загружаем пул" />
      )}
    </section>
  );
}

const Arrow = () => (
  <svg className="flow-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

/** Путь денег: 01 пользователи → 02 vault → 03 пул. Зелёным — где деньги сейчас. */
export function FlowStrip({ vault: v, market: m, symbolA }: Base) {
  const dec = v.decimals;
  const usersLive = !v.inMarket && !v.paused;
  const marketLive = v.inMarket;
  return (
    <section className="panel flow" aria-label="Путь денег">
      <div className={`flow-node ${usersLive ? "live" : ""}`}>
        <div className="flow-k">01 · Пользователи</div>
        <div className="flow-v mono"><Amount raw={v.shareSupply} dec={dec} /></div>
        <div className="flow-s">shares</div>
      </div>
      <Arrow />
      <div className={`flow-node ${usersLive || marketLive ? "live" : ""}`}>
        <div className="flow-k">02 · Vault</div>
        <div className="flow-v mono"><Amount raw={m ? m.vaultA : v.reserve} dec={dec} /></div>
        <div className="flow-s">
          {symbolA}
          {m && m.vaultB > 0n && <> + <Amount raw={m.vaultB} dec={dec} /> B</>}
        </div>
      </div>
      <Arrow />
      <div className={`flow-node ${marketLive ? "live market" : "dim"}`}>
        <div className="flow-k">03 · Пул Raydium</div>
        <div className="flow-v mono">{m ? m.price.toPrecision(4) : "…"}</div>
        <div className="flow-s">
          Цена · {m?.position ? (m.position.inRange ? "позиция в диапазоне" : "позиция вне диапазона") : "позиции нет"}
        </div>
      </div>
    </section>
  );
}
