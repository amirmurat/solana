// Первый экран: слева — сколько в vault и что это значит (простым текстом), справа — график CLMM
// (цена пула и диапазон позиции vault). Ниже — путь денег строкой: Пользователи → Vault → Пул.
import type { VaultView } from "../lib/client";
import { amountPair, shortAmount } from "../lib/format";
import { sharePrice } from "../lib/math";
import type { MarketView } from "../lib/market";
import { RangeChart } from "./RangeChart";

interface Props {
  vault: VaultView;
  market: MarketView | null;
  marketError: string;
  hasMarket: boolean;
  symbolA: string;
  symbolB: string;
}

function Amount({ raw, dec, unit }: { raw: bigint; dec: number; unit?: string }) {
  const a = amountPair(raw, dec);
  return (
    <span title={`${a.exact}${unit ? " " + unit : ""}`}>
      {a.short}
      {unit && <span className="unit">{unit}</span>}
    </span>
  );
}

function Arrow({ live, market, label }: { live: boolean; market?: boolean; label: string }) {
  return (
    <div className={`arrow ${live ? "live" : ""} ${market ? "market" : ""}`}>
      <svg viewBox="0 0 40 20" fill="none" aria-hidden>
        <path d="M2 7 H34 M29 3 L35 7 L29 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M38 13 H6 M11 9 L5 13 L11 17" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>{label}</span>
    </div>
  );
}

export function MoneyFlow({ vault: v, market: m, marketError, hasMarket, symbolA, symbolB }: Props) {
  const dec = v.decimals;
  const price = sharePrice(v.totalTokens, v.totalShares, dec);
  const unitBase = 10n ** BigInt(dec);
  const pct = v.totalShares > 0n ? (Number(price) / Number(unitBase) - 1) * 100 : 0;
  const usersLive = !v.inMarket && !v.paused;
  const marketLive = v.inMarket;
  const hasFees = !!m && m.totalFeesA + m.totalFeesB > 0n;
  const S = (x: bigint) => shortAmount(x, dec);

  const state = v.inMarket
    ? { cls: "market", title: "Деньги в рынке.", text: "Часть токенов vault работает в пуле Raydium. Внесение и вывод закрыты контрактом, пока админ не вернёт деньги (sync_vault)." }
    : v.paused
      ? { cls: "paused", title: "Пауза.", text: "Новые депозиты и карточки выключены. Вывести свои токены можно." }
      : { cls: "", title: "Обычный режим.", text: "Все токены лежат в vault: можно вносить и выводить." };

  return (
    <section className="card hero" aria-labelledby="hero-title">
      <div className="hero-grid">
        <div>
          <p className="eyebrow" id="hero-title">Vault · Solana devnet</p>
          <div className="hero-value">
            <Amount raw={v.totalTokens} dec={dec} unit={symbolA} />
          </div>
          <p className="lede">
            {v.totalShares === 0n ? (
              <>Vault пуст и ждёт первого депозита. Комиссия входа — 1%, минимум {S(v.minDeposit)} {symbolA}.</>
            ) : (
              <>
                Это деньги {S(v.totalShares)} shares. Одна доля стоит <b className="num">{S(price)}</b> {symbolA}
                {Math.abs(pct) >= 0.01 && (
                  <span className="accent"> ({pct > 0 ? "+" : "−"}{Math.abs(pct).toFixed(2)}% к цене 1 : 1)</span>
                )}
                .
              </>
            )}
            {hasFees && (
              <>
                {" "}За всё время позиции vault заработали в пуле {S(m!.totalFeesA)} {symbolA} и {S(m!.totalFeesB)} {symbolB} комиссий.
              </>
            )}
          </p>
          <div className={`state ${state.cls}`} role="status">
            <span className="sq" aria-hidden />
            <span>
              <b>{state.title}</b> {state.text}
            </span>
          </div>
        </div>

        <div>
          {!hasMarket ? (
            <p className="muted">Пул Raydium не подключён к этому vault.</p>
          ) : m ? (
            <RangeChart price={m.price} position={m.position} symbolA={symbolA} symbolB={symbolB} />
          ) : marketError ? (
            <p className="bad">{marketError}</p>
          ) : (
            <div className="skeleton" style={{ height: 240 }} aria-label="Загружаем пул" />
          )}
        </div>
      </div>

      <div className="flow">
        <div className={`node ${usersLive ? "active" : ""}`}>
          <div className="title">01 · пользователи</div>
          <div className="big"><Amount raw={v.shareSupply} dec={dec} unit="shares" /></div>
          <div className="line">вносят {symbolA}, получают доли</div>
        </div>
        <Arrow live={usersLive} label="депозит / вывод" />
        <div className={`node ${usersLive || marketLive ? "active" : ""}`}>
          <div className="title">02 · vault <span className="tag">PDA</span></div>
          <div className="big"><Amount raw={m ? m.vaultA : v.reserve} dec={dec} unit={symbolA} /></div>
          <div className="line">
            {hasMarket ? <>и <b>{m ? <Amount raw={m.vaultB} dec={dec} unit={symbolB} /> : "…"}</b> · ключа нет ни у кого</> : "ключа нет ни у кого"}
          </div>
        </div>
        <Arrow live={marketLive} market label="swap / позиция" />
        <div className={`node market ${marketLive ? "active" : ""}`}>
          <div className="title">03 · пул raydium <span className="tag">CLMM</span></div>
          <div className="big">{m ? m.price.toPrecision(4) : "…"}<span className="unit">{symbolB} за 1 {symbolA}</span></div>
          <div className="line">комиссия пула 0.25% · {m?.position ? (m.position.inRange ? "позиция работает" : "цена вне позиции") : "позиции нет"}</div>
        </div>
      </div>
    </section>
  );
}
