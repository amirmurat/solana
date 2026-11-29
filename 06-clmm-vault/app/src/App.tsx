import { useCallback, useEffect, useRef, useState } from "react";
import { AccountPanel } from "./components/AccountPanel";
import { AdminPanel } from "./components/AdminPanel";
import { Explainer } from "./components/Explainer";
import { History } from "./components/History";
import { ChartCard, FlowStrip, HeroStrip } from "./components/MoneyFlow";
import { Toasts, type Toast } from "./components/Toasts";
import { CONFIGURED, EXPLORER, POOL_ID, PROGRAM_ID, TOKEN_MINT, TOKEN_MINT_B, TOKEN_SYMBOL, TOKEN_SYMBOL_B } from "./config";
import { useMarket } from "./hooks/useMarket";
import type { UserView, VaultView } from "./lib/client";
import { describeError } from "./lib/errors";
import { shortKey } from "./lib/format";
import { connection, client as vaultClient } from "./lib/vault";
import { connectInjected, devWallet, hasInjectedWallet, onInjectedEvent, type BrowserWallet } from "./lib/wallet";

const MARKET_CFG =
  PROGRAM_ID && TOKEN_MINT && TOKEN_MINT_B && POOL_ID
    ? { connection, programId: PROGRAM_ID, mintA: TOKEN_MINT, mintB: TOKEN_MINT_B, poolId: POOL_ID }
    : null;

export default function App() {
  const [wallet, setWallet] = useState<BrowserWallet | null>(null);
  const [vault, setVault] = useState<VaultView | null | undefined>(undefined); // undefined = грузим
  const [user, setUser] = useState<UserView | null>(null);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [version, setVersion] = useState(0); // после каждого действия: рынок и история перечитываются

  const walletRef = useRef<BrowserWallet | null>(null);
  walletRef.current = wallet;
  const requestId = useRef(0);
  const userChoseWallet = useRef(false);
  const toastId = useRef(0);

  const hasMarket = !!(vault?.pairSet && MARKET_CFG);
  const { market, view: marketView, error: marketError } = useMarket(hasMarket ? MARKET_CFG : null, version);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const toast = (t: Omit<Toast, "id">, replace?: number) => {
    const id = replace ?? ++toastId.current;
    setToasts((all) => [...all.filter((x) => x.id !== id), { ...t, id }].slice(-4));
    return id;
  };

  const retryTimer = useRef<ReturnType<typeof setTimeout>>();
  const refresh = useCallback(async (attempt = 0): Promise<void> => {
    const client = vaultClient;
    if (!client) return;
    clearTimeout(retryTimer.current);
    const id = ++requestId.current;
    const w = walletRef.current;
    // медленный ответ для кошелька A не должен перезаписать данные кошелька B
    const stale = () => id !== requestId.current || walletRef.current !== w;
    try {
      const [v, u] = await Promise.all([client.loadVault(), w ? client.loadUser(w.publicKey) : null]);
      if (stale()) return;
      setVault(v);
      setUser(u);
      setLoadError("");
    } catch (e) {
      if (stale()) return;
      const text = describeError(e);
      // Публичный devnet часто отвечает 429: повторяем сами (3 → 6 → 12 → 20 с), старые данные не стираем
      if (/429|лимит/i.test(text)) {
        const delay = Math.min(20_000, 3000 * 2 ** attempt);
        setLoadError(`Сеть devnet перегружена — пробуем снова через ${Math.round(delay / 1000)} с.`);
        retryTimer.current = setTimeout(() => refresh(attempt + 1), delay);
      } else setLoadError(text);
    }
  }, []);
  useEffect(() => () => clearTimeout(retryTimer.current), []);

  useEffect(() => {
    setUser(null);
    setLoadError("");
    refresh();
    const timer = setInterval(refresh, 20_000);
    return () => clearInterval(timer);
  }, [wallet, refresh]);

  // Phantom: тихое подключение, смена аккаунта, отключение из кошелька
  useEffect(() => {
    if (!hasInjectedWallet()) return;
    const usingPhantom = () => walletRef.current?.kind === "injected";
    connectInjected(true)
      .then((w) => !userChoseWallet.current && setWallet(w))
      .catch(() => {});
    const offAccount = onInjectedEvent("accountChanged", () => {
      if (!usingPhantom()) return;
      connectInjected(true)
        .then((w) => usingPhantom() && setWallet(w))
        .catch(() => usingPhantom() && setWallet(null));
    });
    const offDisconnect = onInjectedEvent("disconnect", () => usingPhantom() && setWallet(null));
    return () => {
      offAccount();
      offDisconnect();
    };
  }, []);

  async function connect(kind: "injected" | "dev") {
    userChoseWallet.current = true;
    try {
      setWallet(import.meta.env.DEV && kind === "dev" ? devWallet() : await connectInjected());
    } catch (e) {
      toast({ kind: "error", title: "Кошелёк не подключён", detail: describeError(e) });
    }
  }

  async function disconnect() {
    userChoseWallet.current = true;
    await wallet?.disconnect().catch(() => {});
    setWallet(null);
  }

  /** Любое действие: уведомление «ждём» → «готово + Explorer» или понятная ошибка; потом перечитать всё. */
  async function run(okText: string, send: () => Promise<string>, pending = "Подтвердите в кошельке…"): Promise<boolean> {
    setBusy(true);
    const id = toast({ kind: "pending", title: pending, detail: "Подпись в кошельке → отправка → подтверждение сети" });
    try {
      const sig = await send();
      toast({ kind: "ok", title: okText, sig }, id);
      return true;
    } catch (e) {
      console.error(e);
      toast({ kind: "error", title: "Транзакция не прошла", detail: describeError(e) }, id);
      return false;
    } finally {
      setBusy(false);
      setVersion((x) => x + 1);
      await refresh();
    }
  }

  if (!CONFIGURED || !vaultClient) {
    return (
      <div className="page">
        <div className="card">
          <h2>CLMM Vault не настроен</h2>
          <p className="muted">
            В <code>app/src/vault-config.json</code> нет programId/tokenMint. Админ: задеплойте программу в devnet и выполните{" "}
            <code>npm run setup-market</code> в папке <code>06-clmm-vault</code> (README, неделя 14).
          </p>
        </div>
      </div>
    );
  }

  const flowProps = (v: VaultView) => ({
    vault: v,
    market: marketView,
    marketError,
    hasMarket,
    symbolA: TOKEN_SYMBOL,
    symbolB: TOKEN_SYMBOL_B,
  });
  // локальная const: сужение импорта до не-null не переносится в колбэки ниже (TS18047)
  const client = vaultClient;
  const isAdmin = !!(wallet && vault && wallet.publicKey.equals(vault.admin));

  return (
    <div className="page">
      <header className="top">
        <div className="brand">
          <span className="logo" aria-hidden><span /></span>
          <h1>CLMM Vault</h1>
          <span className="badge">Solana devnet</span>
        </div>
        <div className="top-right">
          {wallet ? (
            <>
              <span className="role">{vault === undefined ? "…" : isAdmin ? "Админ" : "Пользователь"}</span>
              <button
                className="secondary"
                aria-label="Скопировать адрес кошелька"
                onClick={() => {
                  navigator.clipboard?.writeText(wallet.publicKey.toBase58());
                  toast({ kind: "ok", title: "Адрес скопирован", detail: wallet.publicKey.toBase58() });
                }}
              >
                {wallet.name} · <span className="mono">{shortKey(wallet.publicKey.toBase58())}</span>
              </button>
              <button className="secondary" onClick={disconnect}>Отключить</button>
            </>
          ) : (
            <>
              {import.meta.env.DEV && (
                <button className="secondary" onClick={() => connect("dev")}>Тестовый кошелёк</button>
              )}
              <button onClick={() => connect("injected")}>Подключить Phantom</button>
            </>
          )}
        </div>
      </header>

      {loadError && (
        <p className="note" role="alert">
          {loadError} <button className="link" onClick={() => refresh()}>Обновить</button>
        </p>
      )}

      {vault === undefined && <div className="panel"><div className="skeleton" style={{ height: 160 }} /></div>}
      {vault === null && (
        <div className="panel">
          <h2>Vault ещё не создан</h2>
          <p className="muted">
            Для токена <code>{shortKey(TOKEN_MINT!.toBase58())}</code> vault нет. Админ: <code>npm run setup-market</code>.
          </p>
        </div>
      )}

      {vault && (
        <>
          <HeroStrip {...flowProps(vault)} />
          <main className="desk">
            <div className="desk-main">
              <ChartCard {...flowProps(vault)} />
              <FlowStrip {...flowProps(vault)} />
            </div>
            <aside className="desk-side">
              {isAdmin && wallet ? (
                <AdminPanel
                  vault={vault}
                  market={market}
                  view={marketView}
                  marketError={marketError}
                  hasMarket={hasMarket}
                  wallet={wallet}
                  symbolA={TOKEN_SYMBOL}
                  symbolB={TOKEN_SYMBOL_B}
                  busy={busy}
                  run={run}
                  setPaused={(paused) => client.setPaused(wallet, paused)}
                />
              ) : (
                <AccountPanel vault={vault} user={user} wallet={wallet} client={client} isAdmin={isAdmin} busy={busy} symbol={TOKEN_SYMBOL} run={run} connect={connect} />
              )}
              <History
                connection={connection}
                vaultState={client.addresses.vaultState}
                programId={PROGRAM_ID!}
                admin={vault.admin}
                me={wallet?.publicKey ?? null}
                version={version}
                explorer={EXPLORER}
              />
            </aside>
          </main>
          <Explainer programId={PROGRAM_ID!} vaultState={client.addresses.vaultState} tokenMint={TOKEN_MINT!} poolId={hasMarket ? POOL_ID : null} explorer={EXPLORER} />
        </>
      )}

      <footer>
        <span>clmm_vault (Anchor)</span>
        <span>Raydium CLMM · devnet</span>
      </footer>
      <Toasts toasts={toasts} dismiss={dismiss} explorer={EXPLORER} />
    </div>
  );
}
