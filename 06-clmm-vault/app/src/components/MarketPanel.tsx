// Рынок vault: что видят все (цена пула, токены vault, позиция, комиссии) и шаги админа
// (swap → позиция → трейдеры → комиссии → закрыть → выйти из рынка). Модуль market.ts с Raydium SDK
// грузится лениво: обычному пользователю он нужен только для чтения.
import { useEffect, useRef, useState } from "react";
import type { PublicKey } from "@solana/web3.js";
import { formatAmount, parseAmount } from "../lib/amount";
import type { Signer } from "../lib/client";
import { describeError } from "../lib/errors";
import type { Market, MarketView, SwapQuote } from "../lib/market";

interface Props {
  programId: PublicKey;
  mintA: PublicKey;
  mintB: PublicKey;
  poolId: PublicKey;
  connection: import("@solana/web3.js").Connection;
  symbolA: string;
  symbolB: string;
  decimals: number;
  wallet: Signer | null;
  isAdmin: boolean;
  busy: boolean;
  version: number; // меняется после каждого действия на странице → перечитать рынок
  run: (okText: string, send: () => Promise<string>) => Promise<boolean>;
  explorer: (kind: "tx" | "address", id: string) => string;
}

const WIDTHS = [10, 20, 50];
const TRADE_AMOUNT = 1000n * 1_000_000n;

export function MarketPanel(p: Props) {
  const [market, setMarket] = useState<Market | null>(null);
  const [view, setView] = useState<MarketView | null>(null);
  const [error, setError] = useState("");
  const [swapText, setSwapText] = useState("");
  const [quote, setQuote] = useState<SwapQuote | null>(null);
  const [quoteError, setQuoteError] = useState("");
  const [width, setWidth] = useState(20);
  const [plan, setPlan] = useState<{ usesA: bigint; usesB: bigint; priceLower: number; priceUpper: number } | null>(null);
  const [planError, setPlanError] = useState("");
  const quoteId = useRef(0);

  const fmtA = (x: bigint) => `${formatAmount(x, p.decimals)} ${p.symbolA}`;
  const fmtB = (x: bigint) => `${formatAmount(x, p.decimals)} ${p.symbolB}`;
  const price = (x: number) => x.toPrecision(6).replace(/\.?0+$/, "");

  useEffect(() => {
    let alive = true;
    import("../lib/market")
      .then(({ makeMarket }) => alive && setMarket(makeMarket(p.connection, p.programId, p.mintA, p.mintB, p.poolId)))
      .catch((e) => alive && setError(describeError(e)));
    return () => {
      alive = false;
    };
  }, [p.connection, p.programId, p.mintA, p.mintB, p.poolId]);

  useEffect(() => {
    if (!market) return;
    let alive = true;
    const load = () =>
      market
        .load()
        .then((v) => alive && (setView(v), setError("")))
        .catch((e) => alive && setError(describeError(e)));
    load();
    const t = setInterval(load, 30_000); // пул читается тяжелее vault — реже, чтобы не ловить 429
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [market, p.version]);

  // Котировка swap: через 400 мс после ввода
  const maxSwap = view ? view.vaultA / 2n : 0n;
  let swapAmount: bigint | null = null;
  let swapInputError = "";
  if (swapText.trim()) {
    try {
      swapAmount = parseAmount(swapText, p.decimals);
      if (swapAmount === 0n) swapInputError = "Сумма должна быть больше нуля";
      else if (swapAmount > maxSwap) swapInputError = `Контракт разрешает не больше 50% ${p.symbolA} за раз: ${fmtA(maxSwap)}`;
    } catch (e: any) {
      swapInputError = e.message;
    }
  }
  useEffect(() => {
    setQuoteError("");
    if (!market || swapAmount === null || swapInputError) {
      setQuote(null);
      return;
    }
    const id = ++quoteId.current;
    const t = setTimeout(() => {
      market
        .quoteSwap(swapAmount!, true)
        .then((q) => id === quoteId.current && setQuote(q))
        .catch((e) => id === quoteId.current && setQuoteError(describeError(e)));
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [market, swapText, view?.vaultA, view?.price]);

  // План позиции: пересчёт только при смене ширины или балансов vault (не на каждый опрос раз в 20 с,
  // иначе кнопка мигает «выключена», пока devnet отвечает)
  const hasPosition = !!view?.position;
  useEffect(() => {
    setPlanError("");
    if (!market || !p.isAdmin || !view || hasPosition || (view.vaultA === 0n && view.vaultB === 0n)) {
      setPlan(null);
      return;
    }
    let alive = true;
    market
      .planPosition(width)
      .then((pl) => alive && setPlan(pl))
      .catch((e) => alive && (setPlan(null), setPlanError(describeError(e))));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [market, width, view?.vaultA, view?.vaultB, hasPosition, p.isAdmin]);

  const w = p.wallet;
  const act = (okText: string, send: (m: Market, w: Signer) => Promise<string>) => () =>
    market && w && p.run(okText, () => send(market, w));

  const v = view;
  const freshQuote = quote && swapAmount !== null && quote.amountIn === swapAmount ? quote : null;
  const canSwap = !!(v && !v.position && freshQuote && !swapInputError && !p.busy);
  const canExit = !!(v && !v.position && (v.inMarket || v.vaultB > 0n));

  return (
    <section className="card">
      <h2>Рынок: Raydium CLMM</h2>
      {error && <p className="bad small">Рынок: {error}</p>}
      {!v && !error && <p className="muted">Загружаем пул Raydium…</p>}
      {v && (
        <>
          <dl className="stats">
            <div>
              <dt>Цена в пуле</dt>
              <dd>
                1 {p.symbolA} = {price(v.price)} {p.symbolB}
              </dd>
            </div>
            <div>
              <dt>У vault</dt>
              <dd>
                {fmtA(v.vaultA)}
                <br />
                {fmtB(v.vaultB)}
              </dd>
            </div>
            <div>
              <dt>Позиция vault</dt>
              <dd>
                {v.position ? (
                  <>
                    {price(v.position.priceLower)} – {price(v.position.priceUpper)}{" "}
                    <span className={v.position.inRange ? "" : "warn"}>{v.position.inRange ? "· в диапазоне" : "· вне диапазона"}</span>
                  </>
                ) : (
                  "нет"
                )}
              </dd>
            </div>
            <div>
              <dt>Комиссии заработано</dt>
              <dd>
                {fmtA(v.totalFeesA)}
                <br />
                {fmtB(v.totalFeesB)}
              </dd>
            </div>
          </dl>
          <p className="muted small">
            Пул <a href={p.explorer("address", p.poolId.toBase58())} target="_blank" rel="noreferrer">{p.poolId.toBase58().slice(0, 4)}…{p.poolId.toBase58().slice(-4)}</a>{" "}
            · программа Raydium CLMM · комиссия пула 0.25% · vault меняет и ставит ликвидность сам, через CPI с подписью PDA.
          </p>

          {p.isAdmin && w && (
            <>
              <h3 style={{ marginTop: 16 }}>Админ: деньги vault в рынок и обратно</h3>
              <div className="actions">
                <form
                  className="action"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (canSwap && market && (await p.run(`Swap: ${fmtA(swapAmount!)} → ${fmtB(freshQuote!.amountOut)}.`, () => market.swap(w, swapAmount!, true))))
                      setSwapText("");
                  }}
                >
                  <h3>1. Swap {p.symbolA} → {p.symbolB}</h3>
                  <div className="row">
                    <input
                      inputMode="decimal"
                      placeholder={`0 ${p.symbolA}`}
                      value={swapText}
                      onChange={(e) => setSwapText(e.target.value)}
                      disabled={p.busy || !!v.position}
                      aria-label={`Swap: сумма в ${p.symbolA}`}
                    />
                    <button type="button" className="ghost" disabled={p.busy || maxSwap === 0n || !!v.position} onClick={() => setSwapText(formatAmount(maxSwap, p.decimals))}>
                      50%
                    </button>
                  </div>
                  <p className="hint">
                    {v.position ? (
                      "Пока позиция открыта, swap не нужен."
                    ) : swapInputError ? (
                      <span className="bad">{swapInputError}</span>
                    ) : quoteError ? (
                      <span className="bad">{quoteError}</span>
                    ) : freshQuote ? (
                      <>
                        Получите ≈ {fmtB(freshQuote.amountOut)} · минимум {fmtB(freshQuote.minAmountOut)} (slippage 1%) · влияние на цену{" "}
                        {freshQuote.priceImpact.toFixed(2)}%
                      </>
                    ) : swapAmount !== null ? (
                      "Считаем котировку…"
                    ) : (
                      `Не больше 50% ${p.symbolA} за раз: ${fmtA(maxSwap)}`
                    )}
                  </p>
                  <button type="submit" disabled={!canSwap}>
                    {p.busy ? "Ждём подтверждения…" : "Swap через Raydium"}
                  </button>
                </form>

                <div className="action">
                  <h3>2. Позиция в CLMM</h3>
                  {v.position ? (
                    <>
                      <p className="hint">
                        Ликвидность vault в диапазоне {price(v.position.priceLower)} – {price(v.position.priceUpper)}. Комиссии копятся, пока
                        цена внутри.
                      </p>
                      <div className="row-actions">
                        <button disabled={p.busy} onClick={act("Трейдеры наторговали в пуле — позиция заработала комиссии.", (m, w) => m.simulateTraders(w, TRADE_AMOUNT))}>
                          3. Трейдеры торгуют
                        </button>
                        <button disabled={p.busy} onClick={act("Комиссии собраны в vault.", (m, w) => m.collectFees(w))}>
                          4. Собрать комиссии
                        </button>
                        <button className="ghost" disabled={p.busy} onClick={act("Позиция закрыта, токены вернулись в vault.", (m, w) => m.closePosition(w))}>
                          5. Закрыть позицию
                        </button>
                      </div>
                      <p className="hint">«Трейдеры» — кошелёк админа меняет 1000 {p.symbolA} туда и обратно (две подписи).</p>
                    </>
                  ) : (
                    <>
                      <div className="row">
                        {WIDTHS.map((x) => (
                          <button key={x} type="button" className={x === width ? "" : "ghost"} disabled={p.busy} onClick={() => setWidth(x)}>
                            ±{x}%
                          </button>
                        ))}
                      </div>
                      <p className="hint">
                        {planError ? (
                          <span className="bad">{planError}</span>
                        ) : plan ? (
                          <>
                            Диапазон {price(plan.priceLower)} – {price(plan.priceUpper)} · в позицию ≈ {fmtA(plan.usesA)} и {fmtB(plan.usesB)}
                          </>
                        ) : v.vaultB === 0n ? (
                          `Сначала swap: для позиции вокруг цены нужны оба токена.`
                        ) : (
                          "Считаем…"
                        )}
                      </p>
                      <button disabled={p.busy || !plan} onClick={act(`Позиция открыта (±${width}%).`, (m, w) => m.openPosition(w, width))}>
                        Открыть позицию
                      </button>
                    </>
                  )}
                </div>
              </div>
              <div className="row-actions">
                <button disabled={p.busy || !canExit} onClick={act("Vault вышел из рынка: весь TOKEN_B обменян обратно, sync_vault пересчитал total_tokens.", (m, w) => m.exitMarket(w))}>
                  6. Выйти из рынка (swap всего {p.symbolB} → {p.symbolA} + sync_vault)
                </button>
              </div>
              <p className="hint">
                Пока vault в рынке, пользователи не вносят и не выводят. После шага 6 цена share = реальный {p.symbolA} vault / shares.
              </p>
            </>
          )}
        </>
      )}
    </section>
  );
}
