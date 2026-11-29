// «Где сейчас деньги»: главный экран для зала. Пользователи → Vault (PDA) ⇄ Пул Raydium CLMM.
// Подсвечено то звено, где деньги сейчас работают; ниже — простыми словами, что это значит.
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
      {unit && <small> {unit}</small>}
    </span>
  );
}

function Arrow({ live, market, label }: { live: boolean; market?: boolean; label: string }) {
  return (
    <div className={`arrow ${live ? "live" : ""} ${market ? "market" : ""}`} aria-hidden>
      <svg viewBox="0 0 56 24" fill="none">
        <path d="M2 8 H50" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <path d="M54 16 H6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <path d="M44 3 L51 8 L44 13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M12 11 L5 16 L12 21" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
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
  const p6 = (x: number) => x.toPrecision(5).replace(/\.?0+$/, "");

  const state = v.inMarket
    ? {
        cls: "market",
        pill: <span className="pill warn"><span className="dot" />Деньги в рынке</span>,
        text: "Админ отправил часть токенов vault в пул Raydium. Внесение и вывод закрыты контрактом, пока деньги не вернутся (sync_vault).",
      }
    : v.paused
      ? {
          cls: "paused",
          pill: <span className="pill bad"><span className="dot" />Пауза</span>,
          text: "Админ поставил vault на паузу: новые депозиты и карточки выключены. Вывести свои токены можно.",
        }
      : {
          cls: "",
          pill: <span className="pill ok"><span className="dot" />Обычный режим</span>,
          text: "Все токены лежат в vault. Пользователи вносят и выводят; доля каждого — его shares.",
        };

  return (
    <section className="card hero" aria-label="Где сейчас деньги">
      <div className="card-head">
        <div>
          <h2>Где сейчас деньги</h2>
          <p className="sub">Данные читаются прямо из devnet: аккаунт VaultState, токен-аккаунты vault и пул Raydium</p>
        </div>
        {state.pill}
      </div>

      <div className="kpis">
        <div className="kpi">
          <div className="label">Всего в vault <span className="tech">total_tokens</span></div>
          <div className="value"><Amount raw={v.totalTokens} dec={dec} unit={symbolA} /></div>
        </div>
        <div className="kpi">
          <div className="label">Цена 1 share {v.inMarket && <span className="warn small">заморожена</span>}</div>
          <div className="value"><Amount raw={price} dec={dec} unit={symbolA} /></div>
        </div>
        <div className="kpi">
          <div className="label">Выпущено shares <span className="tech">total_shares</span></div>
          <div className="value"><Amount raw={v.totalShares} dec={dec} /></div>
        </div>
        <div className="kpi">
          <div className="label">Комиссии пула <span className="tech">total_fees</span></div>
          <div className="value" style={{ fontSize: 20 }}>
            {!m ? (
              <span className="faint">—</span>
            ) : (
              <>
                <Amount raw={m.totalFeesA} dec={dec} unit={symbolA} />
                <br />
                <Amount raw={m.totalFeesB} dec={dec} unit={symbolB} />
              </>
            )}
          </div>
        </div>
      </div>

      <div className="flow">
        <div className={`node ${usersLive ? "active" : ""}`}>
          <div className="title">👥 Пользователи</div>
          <div className="big"><Amount raw={v.shareSupply} dec={dec} /> <small className="muted">shares</small></div>
          <div className="line">комиссия депозита <b>1%</b> · минимум <b><Amount raw={v.minDeposit} dec={dec} /></b></div>
        </div>
        <Arrow live={usersLive} label="депозит / вывод" />
        <div className={`node ${usersLive || marketLive ? "active" : ""}`}>
          <div className="title">🏦 Vault <span className="tech">PDA</span></div>
          <div className="big"><Amount raw={m ? m.vaultA : v.reserve} dec={dec} unit={symbolA} /></div>
          <div className="line">
            {hasMarket ? (
              <>
                + <b>{m ? <Amount raw={m.vaultB} dec={dec} unit={symbolB} /> : "…"}</b>
              </>
            ) : (
              "пара Raydium не задана"
            )}
          </div>
          <div className="line">учтено: <b><Amount raw={v.totalTokens} dec={dec} unit={symbolA} /></b></div>
        </div>
        <Arrow live={marketLive} market label="swap · позиция" />
        <div className={`node market ${marketLive ? "active" : ""}`}>
          <div className="title">🌊 Пул Raydium CLMM</div>
          {hasMarket ? (
            m ? (
              <>
                <div className="big">{p6(m.price)}</div>
                <div className="line">{symbolB} за 1 {symbolA} · комиссия пула 0.25%</div>
                <div className="line">
                  позиция vault:{" "}
                  {m.position ? (
                    <b className={m.position.inRange ? "ok" : "warn"}>
                      {p6(m.position.priceLower)}–{p6(m.position.priceUpper)} {m.position.inRange ? "· в диапазоне" : "· вне диапазона"}
                    </b>
                  ) : (
                    <b>нет</b>
                  )}
                </div>
              </>
            ) : marketError ? (
              <div className="line bad">{marketError}</div>
            ) : (
              <div className="skeleton" style={{ marginTop: 10 }} />
            )
          ) : (
            <div className="line">Рынок не подключён (npm run setup-market)</div>
          )}
        </div>
      </div>

      <div className={`state-line ${state.cls}`}>{state.text}</div>
    </section>
  );
}
