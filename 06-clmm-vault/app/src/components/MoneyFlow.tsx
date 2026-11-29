// «Где сейчас деньги»: главный экран для зала. Пользователи → Vault (PDA) ⇄ Пул Raydium CLMM.
// Подсвечено звено, где деньги сейчас работают (цвет + текст, не только анимация).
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
    ? { cls: "market", title: "Деньги в рынке.", text: "Админ отправил часть токенов vault в пул Raydium. Внесение и вывод закрыты контрактом до возврата денег (sync_vault)." }
    : v.paused
      ? { cls: "paused", title: "Пауза.", text: "Новые депозиты и карточки выключены. Вывести свои токены можно." }
      : { cls: "", title: "Обычный режим.", text: "Все токены лежат в vault. Пользователи вносят и выводят; доля каждого — его shares." };

  return (
    <section className="card" aria-labelledby="flow-title">
      <div className="card-head">
        <div>
          <h2 id="flow-title">Где сейчас деньги</h2>
          <p className="sub">Данные читаются прямо из devnet: аккаунт VaultState, токен-аккаунты vault и пул Raydium.</p>
        </div>
      </div>

      <div className="kpis">
        <div className="kpi">
          <div className="label">Всего в vault</div>
          <div className="value"><Amount raw={v.totalTokens} dec={dec} unit={symbolA} /></div>
          <div className="tech">total_tokens</div>
        </div>
        <div className="kpi">
          <div className="label">Цена 1 share{v.inMarket && <span className="warn"> · заморожена</span>}</div>
          <div className="value"><Amount raw={price} dec={dec} unit={symbolA} /></div>
          <div className="tech">total_tokens / total_shares</div>
        </div>
        <div className="kpi">
          <div className="label">Выпущено shares</div>
          <div className="value"><Amount raw={v.totalShares} dec={dec} /></div>
          <div className="tech">total_shares</div>
        </div>
        <div className="kpi">
          <div className="label">Заработано в пуле</div>
          <div className="value two">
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
          <div className="tech">total_fees_a / _b</div>
        </div>
      </div>

      <div className="flow">
        <div className={`node ${usersLive ? "active" : ""}`}>
          <div className="title">Пользователи</div>
          <div className="big"><Amount raw={v.shareSupply} dec={dec} unit="shares" /></div>
          <div className="line">комиссия депозита <b>1%</b> · минимум <b><Amount raw={v.minDeposit} dec={dec} /></b></div>
        </div>
        <Arrow live={usersLive} label="депозит и вывод" />
        <div className={`node ${usersLive || marketLive ? "active" : ""}`}>
          <div className="title">Vault <span className="tech">PDA программы</span></div>
          <div className="big"><Amount raw={m ? m.vaultA : v.reserve} dec={dec} unit={symbolA} /></div>
          <div className="line">
            {hasMarket ? <>и <b>{m ? <Amount raw={m.vaultB} dec={dec} unit={symbolB} /> : "…"}</b></> : "пара Raydium не задана"}
          </div>
          <div className="line">учтено: <b><Amount raw={v.totalTokens} dec={dec} unit={symbolA} /></b></div>
        </div>
        <Arrow live={marketLive} market label="swap и позиция" />
        <div className={`node market ${marketLive ? "active" : ""}`}>
          <div className="title">Пул Raydium CLMM</div>
          {!hasMarket ? (
            <div className="line">Рынок не подключён (npm run setup-market)</div>
          ) : m ? (
            <>
              <div className="big">{p5(m.price)}</div>
              <div className="line">{symbolB} за 1 {symbolA} · комиссия 0.25%</div>
              <div className="line">
                позиция vault:{" "}
                {m.position ? (
                  <b className={m.position.inRange ? "ok" : "warn"}>
                    {p5(m.position.priceLower)}–{p5(m.position.priceUpper)}, {m.position.inRange ? "в диапазоне" : "вне диапазона"}
                  </b>
                ) : (
                  <b>нет</b>
                )}
              </div>
            </>
          ) : marketError ? (
            <div className="line bad">{marketError}</div>
          ) : (
            <div className="skeleton" style={{ marginTop: 12 }} />
          )}
        </div>
      </div>

      <div className={`state-line ${state.cls}`} role="status">
        <span className="dot" aria-hidden />
        <span><b>{state.title}</b> {state.text}</span>
      </div>
    </section>
  );
}
