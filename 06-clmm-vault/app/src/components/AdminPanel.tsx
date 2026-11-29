// Панель админа: путь денег vault в рынок и обратно — степпер 1–6 (как на Demo Day) + пауза.
// Текущий шаг подсвечен, остальные объясняют, почему недоступны. Действия — lib/market.ts и client.ts.
import { useEffect, useId, useRef, useState } from "react";
import { formatAmount, parseAmount } from "../lib/amount";
import type { Signer, VaultView } from "../lib/client";
import { describeError } from "../lib/errors";
import { shortAmount } from "../lib/format";
import type { Market, MarketView, SwapQuote } from "../lib/market";

type Run = (okText: string, send: () => Promise<string>, pending?: string) => Promise<boolean>;

interface Props {
  vault: VaultView;
  market: Market | null;
  view: MarketView | null;
  marketError: string;
  hasMarket: boolean;
  wallet: Signer;
  symbolA: string;
  symbolB: string;
  busy: boolean;
  run: Run;
  setPaused: (paused: boolean) => Promise<string>;
}

const WIDTHS = [10, 20, 50];
const TRADE_AMOUNT = 1000n * 1_000_000n;

type StepState = "done" | "current" | "open" | "locked";

/** Недоступные и выполненные шаги — компактная строка; доступные раскрыты с пояснением и действием. */
function Step(p: { n: number; title: string; tech: string; state: StepState; why?: string; showAll?: boolean; children?: React.ReactNode }) {
  const expanded = p.state === "current" || p.state === "open";
  if (!expanded && !p.showAll) return null; // недоступные шаги прячем, пока не попросят «Все шаги»
  return (
    <li className={`step ${p.state} ${expanded ? "" : "compact"}`} aria-current={p.state === "current" ? "step" : undefined}>
      <div className="num">{p.state === "done" ? "✓" : p.n}</div>
      <div>
        <div className="head">
          <b>{p.title}</b>
          {expanded ? <span className="tech">{p.tech}</span> : <span className="state-word">{p.state === "done" ? "готово" : "позже"}</span>}
        </div>
        {expanded && p.why && <p className="why">{p.why}</p>}
        {expanded && p.children && <div className="body">{p.children}</div>}
      </div>
    </li>
  );
}

const STEP_TITLES = ["", "Swap", "Позиция", "Торговля", "Комиссии", "Закрыть", "Выйти"];

export function AdminPanel(p: Props) {
  const { view: v, market } = p;
  const dec = p.vault.decimals;
  const A = (x: bigint) => `${shortAmount(x, dec)} ${p.symbolA}`;
  const B = (x: bigint) => `${shortAmount(x, dec)} ${p.symbolB}`;
  const price = (x: number) => x.toPrecision(5).replace(/\.?0+$/, "");

  const [swapText, setSwapText] = useState("");
  const [quote, setQuote] = useState<SwapQuote | null>(null);
  const [quoteError, setQuoteError] = useState("");
  const [width, setWidth] = useState(20);
  const [plan, setPlan] = useState<{ usesA: bigint; usesB: bigint; priceLower: number; priceUpper: number } | null>(null);
  const [planError, setPlanError] = useState("");
  const [closedOnce, setClosedOnce] = useState(false); // после «Закрыть позицию» следующий шаг — выход
  const [swapTouched, setSwapTouched] = useState(false); // ошибку ввода показываем после blur / нажатия, не во время набора
  const [confirmPause, setConfirmPause] = useState(false);
  const [showAll, setShowAll] = useState(false); // список всех 6 шагов — по запросу
  const swapId = useId();
  const quoteId = useRef(0);

  // Swap: ввод, лимит 50%, котировка через 400 мс
  const maxSwap = v ? v.vaultA / 2n : 0n;
  let swapAmount: bigint | null = null;
  let swapInputError = "";
  if (swapText.trim()) {
    try {
      swapAmount = parseAmount(swapText, dec);
      if (swapAmount === 0n) swapInputError = "Сумма должна быть больше нуля";
      else if (swapAmount > maxSwap) swapInputError = `Контракт разрешает не больше 50% ${p.symbolA} за раз: ${A(maxSwap)}`;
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
  }, [market, swapText, v?.vaultA, v?.price]);
  const freshQuote = quote && swapAmount !== null && quote.amountIn === swapAmount ? quote : null;

  // План позиции — только при смене ширины или балансов (иначе кнопка мигает на каждом опросе)
  const hasPosition = !!v?.position;
  useEffect(() => {
    setPlanError("");
    if (!market || !v || hasPosition || v.vaultB === 0n) {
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
  }, [market, width, v?.vaultA, v?.vaultB, hasPosition]);

  useEffect(() => {
    if (v && !v.inMarket && v.vaultB === 0n) setClosedOnce(false);
  }, [v]);

  const w = p.wallet;
  const act = (okText: string, pending: string, send: (m: Market) => Promise<string>) => () =>
    market && p.run(okText, () => send(market), pending);

  // Какой шаг сейчас
  let current = 0;
  if (v) {
    if (v.position) current = 3;
    else if (v.vaultB > 0n || v.inMarket) current = closedOnce ? 6 : 2;
    else if (v.vaultA > 0n) current = 1;
  }
  const st = (n: number, available: boolean, done: boolean): StepState =>
    done ? "done" : n === current ? "current" : available ? "open" : "locked";

  const swapDone = !!v && (v.vaultB > 0n || !!v.position);
  const posAvail = !!v && !v.position && v.vaultB > 0n;
  const posDone = !!v?.position || closedOnce;
  const exitAvail = !!v && !v.position && (v.inMarket || v.vaultB > 0n);

  return (
    <section className="card">
      <div className="card-head">
        <h2>Управление рынком</h2>
        <span className="tech">CPI → Raydium CLMM</span>
      </div>

      {!p.hasMarket && <p className="note">Рынок не подключён: в vault-config.json нет пула (npm run setup-market).</p>}
      {p.hasMarket && !v && (p.marketError ? <p className="note bad">{p.marketError}</p> : <div className="skeleton" />)}

      {v && (
        <div className="progress" aria-label="Прогресс сценария">
          <div className="progress-head">
            {current === 0 ? (
              <span><b>Ждём депозит.</b> Шаги откроются, когда пользователь внесёт токены в vault.</span>
            ) : (
              <span>
                <b>Шаг {current} из 6</b> · {STEP_TITLES[current]}
              </span>
            )}
          </div>
          <div className="progress-bar" aria-hidden>
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <span key={n} className={n < current ? "done" : n === current ? "current" : ""} />
            ))}
          </div>
        </div>
      )}

      {v && (
        <ol className="steps">
          <Step
            showAll={showAll}
            n={1}
            title={`Swap ${p.symbolA} → ${p.symbolB}`}
            tech="swap(amount_in, min_out, a_to_b)"
            state={st(1, !v.position && v.vaultA > 0n, swapDone && current !== 1)}
            why={
              v.vaultA === 0n && !v.position
                ? "В vault нет токенов: сначала пользователи вносят депозит."
                : v.position
                  ? "Пока позиция открыта, swap не нужен."
                  : "Часть токенов vault меняется в пуле на второй токен пары — для позиции нужны оба."
            }
          >
            <form
              className="action"
              onSubmit={async (e) => {
                e.preventDefault();
                if (p.busy || !market) return;
                if (swapInputError || swapAmount === null || !freshQuote) return setSwapTouched(true);
                if (await p.run(`Swap: ${A(swapAmount)} → ${B(freshQuote.amountOut)}`, () => market.swap(w, swapAmount!, true), `Swap ${A(swapAmount)} через Raydium…`)) {
                  setSwapText("");
                  setSwapTouched(false);
                }
              }}
            >
              <div className="field-label">
                <label htmlFor={swapId}>Сколько {p.symbolA} обменять</label>
                <button type="button" className="link" disabled={p.busy || maxSwap === 0n} onClick={() => (setSwapText(formatAmount(maxSwap, dec)), setSwapTouched(false))}>
                  Вставить 50%: {A(maxSwap)}
                </button>
              </div>
              <div className="row">
                <input
                  id={swapId}
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  value={swapText}
                  onChange={(e) => (setSwapText(e.target.value), setSwapTouched(false))}
                  onBlur={() => swapText.trim() && setSwapTouched(true)}
                  disabled={p.busy}
                  aria-invalid={swapTouched && !!swapInputError}
                  aria-describedby={`${swapId}-help`}
                />
                <button type="submit" disabled={p.busy}>Обменять</button>
              </div>
              <div id={`${swapId}-help`} aria-live="polite" className={`breakdown ${(swapTouched && swapInputError) || quoteError ? "bad" : freshQuote ? "" : "info"}`}>
                {(swapTouched && swapInputError) || quoteError ? (
                  (swapTouched && swapInputError) || quoteError
                ) : freshQuote ? (
                  <>
                    <div className="r"><span>Получит vault</span><b>≈ {B(freshQuote.amountOut)}</b></div>
                    <div className="r"><span>Минимум (slippage 1%)</span><b>{B(freshQuote.minAmountOut)}</b></div>
                    <div className="r"><span>Влияние на цену</span><b>{freshQuote.priceImpact.toFixed(2)}%</b></div>
                  </>
                ) : swapAmount !== null && !swapInputError ? (
                  "Считаем котировку Raydium…"
                ) : (
                  `Котировку считает Raydium SDK по текущему пулу. За один swap — не больше 50% ${p.symbolA} (иначе SwapTooLarge).`
                )}
              </div>
            </form>
          </Step>

          <Step
            showAll={showAll}
            n={2}
            title="Открыть позицию в CLMM"
            tech="open_position(tick_lower, tick_upper, …)"
            state={st(2, posAvail, posDone && current !== 2)}
            why={posAvail || current === 2 ? "Vault кладёт A и B в выбранный ценовой диапазон и зарабатывает комиссии, пока цена внутри." : v.position ? "Позиция уже открыта." : "Сначала шаг 1: нужны оба токена."}
          >
            <div className="row-wrap">
              <span className="muted small" id={`${swapId}-w`}>Диапазон вокруг текущей цены</span>
              <div className="seg" role="group" aria-labelledby={`${swapId}-w`}>
                {WIDTHS.map((x) => (
                  <button key={x} type="button" aria-pressed={x === width} disabled={p.busy} onClick={() => setWidth(x)}>
                    ±{x}%
                  </button>
                ))}
              </div>
            </div>
            <div className={`breakdown ${planError ? "bad" : ""}`}>
              {planError ? (
                planError
              ) : plan ? (
                <>
                  <div className="r"><span>Диапазон цены</span><b>{price(plan.priceLower)} – {price(plan.priceUpper)} {p.symbolB}</b></div>
                  <div className="r"><span>В позицию</span><b>{A(plan.usesA)} + {B(plan.usesB)}</b></div>
                </>
              ) : (
                <span className="muted">Считаем, сколько токенов уйдёт в позицию…</span>
              )}
            </div>
            <button disabled={p.busy || !plan} onClick={act(`Позиция открыта (±${width}%)`, "Открываем позицию в Raydium…", (m) => m.openPosition(w, width))}>
              Открыть позицию ±{width}%
            </button>
          </Step>

          <Step
            showAll={showAll}
            n={3}
            title="Трейдеры торгуют в пуле"
            tech="Raydium swap (кошелёк админа)"
            state={st(3, !!v.position, false)}
            why={v.position ? `Демо-трейдер меняет ${A(TRADE_AMOUNT)} туда и обратно — позиция vault получает долю комиссии 0.25%. Две подписи.` : "Нужна открытая позиция."}
          >
            <button disabled={p.busy} onClick={act("Трейдеры наторговали — позиция заработала комиссии", "Два swap трейдера в пуле…", (m) => m.simulateTraders(w, TRADE_AMOUNT))}>
              Запустить торговлю
            </button>
          </Step>

          <Step
            showAll={showAll}
            n={4}
            title="Собрать комиссии"
            tech="collect_fees → total_fees_a/b"
            state={st(4, !!v.position, false)}
            why={v.position ? `Уже собрано: ${A(v.totalFeesA)} и ${B(v.totalFeesB)}. Ликвидность остаётся в пуле.` : "Нужна открытая позиция."}
          >
            <button disabled={p.busy} onClick={act("Комиссии собраны в vault", "Забираем комиссии позиции…", (m) => m.collectFees(w))}>
              Собрать комиссии
            </button>
          </Step>

          <Step
            showAll={showAll}
            n={5}
            title="Закрыть позицию"
            tech="close_position"
            state={st(5, !!v.position, closedOnce)}
            why={v.position ? "Ликвидность и комиссии возвращаются в vault, рента NFT — админу." : "Нечего закрывать."}
          >
            <button
              className="secondary"
              disabled={p.busy}
              onClick={async () => {
                if (market && (await p.run("Позиция закрыта, токены вернулись в vault", () => market.closePosition(w), "Закрываем позицию…"))) setClosedOnce(true);
              }}
            >
              Закрыть позицию
            </button>
          </Step>

          <Step
            showAll={showAll}
            n={6}
            title="Выйти из рынка"
            tech="swap(all B → A) + sync_vault — одна транзакция"
            state={st(6, exitAvail, false)}
            why={
              exitAvail
                ? `Весь ${p.symbolB} меняется обратно, sync_vault пересчитывает total_tokens по реальному балансу. Пользователи снова вносят и выводят.`
                : v.position
                  ? "Сначала закройте позицию."
                  : "Vault и так не в рынке."
            }
          >
            <button disabled={p.busy} onClick={act("Vault вышел из рынка, цена share пересчитана", "Swap всего B → A и sync_vault…", (m) => m.exitMarket(w))}>
              Вернуть деньги в vault
            </button>
          </Step>
        </ol>
      )}
      {v && (
        <button type="button" className="link" style={{ marginTop: 8 }} aria-expanded={showAll} onClick={() => setShowAll((x) => !x)}>
          {showAll ? "Скрыть остальные шаги" : "Все шаги сценария (6)"}
        </button>
      )}

      <div className="row-wrap" style={{ marginTop: 16 }}>
        <span className="muted small">
          Пауза: депозиты выключены, вывод работает.
        </span>
        <span className="spacer" />
        {p.vault.paused ? (
          <button className="secondary" disabled={p.busy} onClick={() => p.run("Пауза снята", () => p.setPaused(false), "Снимаем паузу…")}>
            Снять паузу
          </button>
        ) : (
          !confirmPause && (
            <button className="secondary" disabled={p.busy} onClick={() => setConfirmPause(true)}>
              Поставить на паузу
            </button>
          )
        )}
      </div>
      {confirmPause && !p.vault.paused && (
        <div className="confirm" role="alertdialog" aria-label="Подтвердите паузу" style={{ marginTop: 12 }} onKeyDown={(e) => e.key === "Escape" && setConfirmPause(false)}>
          <span>
            Поставить vault <b>на паузу</b>? Все пользователи перестанут вносить токены и создавать карточки, пока пауза не снята.
          </span>
          <div className="row-wrap">
            <button className="secondary" autoFocus onClick={() => setConfirmPause(false)}>
              Не ставить
            </button>
            <button
              className="danger solid"
              disabled={p.busy}
              onClick={async () => {
                await p.run("Vault на паузе", () => p.setPaused(true), "Ставим паузу…");
                setConfirmPause(false);
              }}
            >
              Поставить на паузу
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
