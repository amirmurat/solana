// «Где сейчас деньги»: главный экран для зала. Одно крупное число (сколько в vault) + статус,
// под ним путь денег: Пользователи → Vault (PDA) ⇄ Пул Raydium CLMM. Подсвечено звено, где деньги сейчас.
import type { ReactNode } from "react";
import type { VaultView } from "../lib/client";
import { amountPair } from "../lib/format";
import { sharePrice } from "../lib/math";
import type { MarketView } from "../lib/market";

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

// Линейные иконки одного стиля (24px, stroke 1.75) — вместо эмодзи
const Icon = {
  users: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="9" cy="8" r="3.25" />
      <path d="M3 19c.7-3.2 3.1-5 6-5s5.3 1.8 6 5" />
      <path d="M16 5.2a3 3 0 0 1 0 5.6M18 14.4c1.6.7 2.6 2.2 3 4.6" />
    </svg>
  ),
  vault: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3" y="4" width="18" height="15" rx="2.5" />
      <circle cx="12" cy="11.5" r="3.25" />
      <path d="M12 8.25V7M12 16v-1.25M6 19v1.5M18 19v1.5" />
    </svg>
  ),
  pool: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3 8c1.5 0 1.5-1.5 3-1.5S7.5 8 9 8s1.5-1.5 3-1.5S13.5 8 15 8s1.5-1.5 3-1.5S19.5 8 21 8" />
      <path d="M3 13c1.5 0 1.5-1.5 3-1.5S7.5 13 9 13s1.5-1.5 3-1.5 1.5 1.5 3 1.5 1.5-1.5 3-1.5 1.5 1.5 3 1.5" />
      <path d="M3 18c1.5 0 1.5-1.5 3-1.5S7.5 18 9 18s1.5-1.5 3-1.5 1.5 1.5 3 1.5 1.5-1.5 3-1.5 1.5 1.5 3 1.5" />
    </svg>
  ),
};

function Node(p: { icon: ReactNode; title: string; tag?: string; active: boolean; tone?: "market"; children: ReactNode }) {
  return (
    <div className={`node ${p.active ? "active" : ""} ${p.tone ?? ""}`}>
      <div className="title">
        <span className="ico">{p.icon}</span>
        {p.title}
        {p.tag && <span className="tag">{p.tag}</span>}
      </div>
      {p.children}
    </div>
  );
}

function Arrow({ live, market, label }: { live: boolean; market?: boolean; label: string }) {
  return (
    <div className={`arrow ${live ? "live" : ""} ${market ? "market" : ""}`}>
      <svg viewBox="0 0 48 24" fill="none" aria-hidden>
        <path d="M2 8 H42 M36 3 L43 8 L36 13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M46 16 H6 M12 11 L5 16 L12 21" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>{label}</span>
    </div>
  );
}

export function MoneyFlow({ vault: v, market: m, marketError, hasMarket, symbolA, symbolB }: Props) {
  const dec = v.decimals;
  const price = sharePrice(v.totalTokens, v.totalShares, dec);
  const usersLive = !v.inMarket && !v.paused;
  const marketLive = v.inMarket;
  const p5 = (x: number) => x.toPrecision(5).replace(/\.?0+$/, "");

  const state = v.inMarket
    ? { cls: "market", label: "Деньги в рынке", text: "Админ отправил часть токенов vault в пул Raydium. Внесение и вывод закрыты контрактом, пока деньги не вернутся (sync_vault)." }
    : v.paused
      ? { cls: "paused", label: "Пауза", text: "Новые депозиты и карточки выключены. Вывести свои токены можно." }
      : { cls: "ok", label: "Обычный режим", text: "Все токены лежат в vault. Пользователи вносят и выводят; доля каждого — его shares." };

  return (
    <section className="card hero" aria-labelledby="flow-title">
      <div className="hero-top">
        <div>
          <p className="eyebrow" id="flow-title">В vault сейчас</p>
          <div className="hero-value">
            <Amount raw={v.totalTokens} dec={dec} unit={symbolA} />
          </div>
          <p className="hero-sub">
            1 share = <b><Amount raw={price} dec={dec} unit={symbolA} /></b>
            {v.inMarket && <span className="warn"> (заморожена до выхода из рынка)</span>}
            <span className="sep">·</span>
            выпущено <b><Amount raw={v.totalShares} dec={dec} /></b> shares
          </p>
        </div>
        <div className={`status-badge ${state.cls}`} role="status">
          <span className="dot" aria-hidden />
          {state.label}
        </div>
      </div>

      <div className="flow">
        <Node icon={Icon.users} title="Пользователи" active={usersLive}>
          <div className="big"><Amount raw={v.shareSupply} dec={dec} unit="shares" /></div>
          <div className="line">комиссия депозита <b>1%</b> · минимум <b><Amount raw={v.minDeposit} dec={dec} /></b></div>
        </Node>
        <Arrow live={usersLive} label="депозит и вывод" />
        <Node icon={Icon.vault} title="Vault" tag="PDA" active={usersLive || marketLive}>
          <div className="big"><Amount raw={m ? m.vaultA : v.reserve} dec={dec} unit={symbolA} /></div>
          <div className="line">
            {hasMarket ? <>и <b>{m ? <Amount raw={m.vaultB} dec={dec} unit={symbolB} /> : "…"}</b></> : "пара Raydium не задана"}
          </div>
        </Node>
        <Arrow live={marketLive} market label="swap и позиция" />
        <Node icon={Icon.pool} title="Пул Raydium" tag="CLMM" active={marketLive} tone="market">
          {!hasMarket ? (
            <div className="line">Рынок не подключён</div>
          ) : m ? (
            <>
              <div className="big">
                {p5(m.price)} <span className="unit">{symbolB} за 1 {symbolA.replace("TOKEN_", "")}</span>
              </div>
              <div className="line">
                позиция:{" "}
                {m.position ? (
                  <b className={m.position.inRange ? "ok" : "warn"}>
                    {p5(m.position.priceLower)}–{p5(m.position.priceUpper)}, {m.position.inRange ? "в диапазоне" : "вне диапазона"}
                  </b>
                ) : (
                  <b>нет</b>
                )}
              </div>
              <div className="line">
                заработано: <b><Amount raw={m.totalFeesA} dec={dec} unit={symbolA} /></b> и <b><Amount raw={m.totalFeesB} dec={dec} unit={symbolB} /></b>
              </div>
            </>
          ) : marketError ? (
            <div className="line bad">{marketError}</div>
          ) : (
            <div className="skeleton" style={{ marginTop: 12 }} />
          )}
        </Node>
      </div>

      <p className={`state-text ${state.cls}`}>{state.text}</p>
    </section>
  );
}
