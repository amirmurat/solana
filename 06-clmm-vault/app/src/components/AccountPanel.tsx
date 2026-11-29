// «Мой счёт»: подключение → карточка → внести / вывести. Формулы превью — те же, что в контракте (lib/math.ts).
import { useState } from "react";
import type { UserView, VaultClient, VaultView } from "../lib/client";
import { amountPair, shortAmount, shortKey } from "../lib/format";
import { blockedActions } from "../lib/guards";
import { quoteDeposit, quoteWithdraw } from "../lib/math";
import type { BrowserWallet } from "../lib/wallet";
import { ActionForm, type Preview } from "./ActionForm";

const MIN_SOL = 0.005; // примерно на карточку и пару токен-аккаунтов

const DEPOSIT_REASON: Record<string, string> = {
  BelowMinimum: "Меньше минимального депозита",
  SharesTooSmall: "Слишком мало: за эту сумму вы получите 0 shares",
  InvalidAccounting: "Учёт vault не сходится — контракт откажет",
  ZeroAmount: "Сумма должна быть больше нуля",
};

type Run = (okText: string, send: () => Promise<string>, pending?: string) => Promise<boolean>;

interface Props {
  vault: VaultView;
  user: UserView | null;
  wallet: BrowserWallet | null;
  client: VaultClient;
  isAdmin: boolean;
  busy: boolean;
  symbol: string;
  run: Run;
  connect: (kind: "injected" | "dev") => void;
}

export function AccountPanel(p: Props) {
  const [tab, setTab] = useState<"in" | "out">("in");
  const [confirmClose, setConfirmClose] = useState(false);
  const { vault: v, user: u, wallet: w } = p;
  const dec = v.decimals;
  const T = (x: bigint) => `${shortAmount(x, dec)} ${p.symbol}`;
  const S = (x: bigint) => `${shortAmount(x, dec)} shares`;
  const blocked = blockedActions(v);

  if (!w) {
    return (
      <section className="card">
        <div className="card-head">
          <h2>Мой счёт</h2>
        </div>
        <div className="empty">
          <p className="lead">Подключите кошелёк, чтобы вносить и выводить токены</p>
          <p className="small">Phantom → Settings → Developer Settings → Testnet Mode → Solana Devnet</p>
          <div className="row-wrap" style={{ justifyContent: "center", marginTop: 16 }}>
            <button onClick={() => p.connect("injected")}>Подключить Phantom</button>
            {import.meta.env.DEV && (
              <button className="secondary" onClick={() => p.connect("dev")}>Войти тестовым кошельком</button>
            )}
          </div>
        </div>
      </section>
    );
  }

  if (!u) {
    return (
      <section className="card">
        <div className="card-head"><h2>Мой счёт</h2></div>
        <div style={{ display: "grid", gap: 8 }}>
          <div className="skeleton" />
          <div className="skeleton" />
        </div>
      </section>
    );
  }

  const worth = quoteWithdraw(u.shares, v.totalTokens, v.totalShares);
  const depositPreview = (a: bigint): Preview => {
    const q = quoteDeposit(a, v.totalTokens, v.totalShares, v.minDeposit);
    if (!q.ok) return { ok: false, error: DEPOSIT_REASON[q.reason] + (q.reason === "BelowMinimum" ? ` (${T(v.minDeposit)})` : "") };
    return {
      ok: true,
      rows: [
        ["Комиссия 1% (админу)", T(q.fee)],
        ["Попадёт в vault", T(q.net)],
        ["Вы получите", `≈ ${S(q.shares)}`],
      ],
    };
  };
  const withdrawPreview = (s: bigint): Preview => {
    const out = quoteWithdraw(s, v.totalTokens, v.totalShares);
    if (out === 0n) return { ok: false, error: "Слишком мало: за эти shares вы получите 0" };
    return { ok: true, rows: [["Сжигается", S(s)], ["Вы получите", T(out)]] };
  };
  const all = p.client.previewAll(v, u);
  const needsFunds = u.sol < MIN_SOL || (u.tokens === 0n && u.shares === 0n);

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>Мой счёт</h2>
          <p className="sub">
            {p.isAdmin ? "Кошелёк админа: получает комиссию 1% с депозитов" : u.card ? "Карточка создана — можно вносить и выводить" : "Новый пользователь: два шага"}
          </p>
        </div>
      </div>

      <dl className="balances">
        <div>
          <dt>Мои {p.symbol}</dt>
          <dd title={amountPair(u.tokens, dec).exact}>{shortAmount(u.tokens, dec)}</dd>
        </div>
        <div>
          <dt>Мои shares</dt>
          <dd title={amountPair(u.shares, dec).exact}>{shortAmount(u.shares, dec)}</dd>
        </div>
        <div>
          <dt>{v.inMarket ? "Стоили до рынка" : "Стоят сейчас"}</dt>
          <dd title={amountPair(worth, dec).exact}>{shortAmount(worth, dec)} <span className="unit muted small">{p.symbol}</span></dd>
        </div>
      </dl>
      <p className="small faint" style={{ margin: "0 0 16px" }}>
        SOL на комиссии сети: {u.sol.toFixed(4)}
        {u.card && <> · по карточке внесено (net) {T(u.card.deposited)}</>}
      </p>

      {needsFunds && !p.isAdmin && (
        <p className="note">
          Нужны тестовые SOL и {p.symbol}. Админ выполняет в папке 06-clmm-vault:
          <br />
          <code>npm run faucet -- {w.publicKey.toBase58()}</code>
        </p>
      )}
      {p.isAdmin && (
        <p className="note">
          Это кошелёк админа: на его счёт идёт комиссия 1%, поэтому депозит с него контракт отклонит (AliasedAccount). Для роли
          пользователя переключитесь на другой аккаунт в Phantom.
        </p>
      )}

      {p.isAdmin && !u.card ? null : !u.card ? (
        <ol className="steps">
          <li className="step current">
            <div className="num">1</div>
            <div>
              <div className="head">
                <b>Создать карточку</b>
                <span className="tech">create_user_card · PDA</span>
              </div>
              <p className="why">
                {blocked.createCard ??
                  "Ваш личный аккаунт в vault (PDA из seeds user_card + vault + ваш адрес). Рента ≈ 0.0016 SOL вернётся при закрытии."}
              </p>
              <div className="body">
                <button
                  disabled={p.busy || u.sol < MIN_SOL || !!blocked.createCard}
                  onClick={() => p.run("Карточка создана", () => p.client.createCard(w), "Создаём карточку…")}
                >
                  Создать карточку
                </button>
              </div>
            </div>
          </li>
          <li className="step locked">
            <div className="num">2</div>
            <div>
              <div className="head">
                <b>Внести {p.symbol}</b>
                <span className="tech">deposit</span>
              </div>
              <p className="why">Получите shares — свою долю в vault.</p>
            </div>
          </li>
        </ol>
      ) : (
        <>
          <div className="seg full" role="group" aria-label="Действие">
            <button type="button" aria-pressed={tab === "in"} onClick={() => setTab("in")}>
              Внести
            </button>
            <button type="button" aria-pressed={tab === "out"} onClick={() => setTab("out")}>
              Вывести
            </button>
          </div>
          {tab === "in" ? (
            <ActionForm
              key={"in" + w.publicKey.toBase58()}
              label="Сколько внести"
              unit={p.symbol}
              decimals={dec}
              max={u.tokens}
              busy={p.busy}
              blockedReason={blocked.deposit}
              submitLabel="Внести"
              idleHint={`Минимум ${T(v.minDeposit)}. Комиссия 1% идёт админу, остальное — в vault.`}
              preview={depositPreview}
              onSubmit={(a) => p.run(`Внесено ${T(a)}`, () => p.client.deposit(w, a, v.feeWallet), `Вносим ${T(a)}…`)}
            />
          ) : (
            <>
              <ActionForm
                key={"out" + w.publicKey.toBase58()}
                label="Сколько shares вывести"
                unit="shares"
                decimals={dec}
                max={u.shares}
                busy={p.busy}
                blockedReason={blocked.withdraw}
                submitLabel="Вывести"
                idleHint="Shares сжигаются, токены возвращаются по текущей цене share."
                preview={withdrawPreview}
                onSubmit={(s) =>
                  p.run(`Выведено ${S(s)}`, () => p.client.withdraw(w, s, quoteWithdraw(s, v.totalTokens, v.totalShares)), `Выводим ${S(s)}…`)
                }
              />
              <div className="row-wrap" style={{ marginTop: 16 }}>
                <button
                  className="secondary"
                  disabled={p.busy || !!blocked.withdraw || u.shares === 0n}
                  title={blocked.withdraw}
                  onClick={() => p.run(`Выведено всё: ${T(all)}`, () => p.client.withdrawAll(w, all), "Выводим всё…")}
                >
                  Вывести всё — {T(all)}
                </button>
                {u.card.deposited === 0n && u.card.shares === 0n && u.shares === 0n && !confirmClose && (
                  <button className="danger" disabled={p.busy} onClick={() => setConfirmClose(true)}>
                    Закрыть карточку
                  </button>
                )}
              </div>
              {confirmClose && (
                <div className="confirm" role="alertdialog" aria-label="Подтвердите закрытие карточки" onKeyDown={(e) => e.key === "Escape" && setConfirmClose(false)}>
                  <span>
                    Закрыть карточку <b>{shortKey(p.client.addresses.card(w.publicKey).toBase58())}</b>? Аккаунт удалится, рента ≈ 0.0016 SOL
                    вернётся на кошелёк. Чтобы снова вносить, понадобится новая карточка.
                  </span>
                  <div className="row-wrap">
                    <button className="secondary" autoFocus onClick={() => setConfirmClose(false)}>
                      Оставить
                    </button>
                    <button
                      className="danger solid"
                      disabled={p.busy}
                      onClick={async () => {
                        await p.run("Карточка закрыта, рента возвращена", () => p.client.closeCard(w), "Закрываем карточку…");
                        setConfirmClose(false);
                      }}
                    >
                      Закрыть карточку
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
