// «История на блокчейне»: последние транзакции vault прямо из devnet — доказательство, что всё on-chain.
// Читаем при загрузке и после каждого действия (не по таймеру: getTransactions дорогой для публичного RPC).
import { useEffect, useRef, useState } from "react";
import type { Connection, PublicKey } from "@solana/web3.js";
import { describeError } from "../lib/errors";
import { ago, shortKey } from "../lib/format";
import { describeActions, loadDetails, loadSignatures, type HistoryItem } from "../lib/history";

interface Props {
  connection: Connection;
  vaultState: PublicKey;
  programId: PublicKey;
  admin: PublicKey | null;
  me: PublicKey | null;
  version: number;
  explorer: (kind: "tx" | "address", id: string) => string;
}

export function History(p: Props) {
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [error, setError] = useState("");
  const itemsRef = useRef<HistoryItem[] | null>(null);
  itemsRef.current = items;

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const sleep = (ms: number) => new Promise<void>((r) => (timer = setTimeout(r, ms)));
    const is429 = (e: unknown) => /429|лимит/i.test(describeError(e));

    // Публичный devnet легко отвечает 429. Поэтому: (1) один запрос — список подписей со ссылками;
    // (2) детали по одной с паузой, уже известные не перечитываем; не вышло — остаётся «Транзакция с vault».
    (async () => {
      await sleep(p.version === 0 ? 1500 : 2500); // после транзакции RPC нужно пару секунд, чтобы её увидеть
      let list: HistoryItem[] | null = null;
      for (let n = 0; n < 4 && alive && !list; n++) {
        try {
          list = await loadSignatures(p.connection, p.vaultState, 6);
        } catch (e) {
          if (!is429(e) || n === 3) return alive && setError(describeError(e));
          await sleep(3000 * (n + 1));
        }
      }
      if (!alive || !list) return;
      const known = new Map((itemsRef.current ?? []).filter((x) => x.actions.length).map((x) => [x.signature, x]));
      list = list.map((x) => known.get(x.signature) ?? x);
      setItems(list);
      setError("");
      for (let i = 0; i < list.length && alive; i++) {
        if (list[i].actions.length) continue;
        try {
          const full = await loadDetails(p.connection, list[i], p.programId);
          list = list.map((x, j) => (j === i ? full : x));
          if (alive) setItems(list);
        } catch (e) {
          if (is429(e)) await sleep(2500);
        }
        await sleep(350);
      }
    })();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [p.connection, p.vaultState, p.programId, p.version]);

  const who = (signer: string) =>
    p.me && signer === p.me.toBase58() ? "вы" : p.admin && signer === p.admin.toBase58() ? "админ" : shortKey(signer);

  return (
    <section className="card">
      <div className="card-head">
        <h2>История</h2>
        <a className="small" href={p.explorer("address", p.vaultState.toBase58())} target="_blank" rel="noreferrer">
          Все ↗
        </a>
      </div>
      {error && <p className="bad small">{error}</p>}
      {!items && !error && (
        <ul className="history" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <li key={i}>
              <span className="kind" />
              <div className="skeleton" />
            </li>
          ))}
        </ul>
      )}
      {items && items.length === 0 && (
        <div className="empty">
          <p className="lead">Транзакций пока нет</p>
          <p className="small">Первая появится здесь, как только кто-то создаст карточку или внесёт токены.</p>
        </div>
      )}
      {items && items.length > 0 && (
        <ul className="history">
          {items.map((it) => {
            const d = describeActions(it.actions);
            return (
              <li key={it.signature} className={it.failed ? "failed" : ""}>
                <a
                  className="row-link"
                  href={p.explorer("tx", it.signature)}
                  target="_blank"
                  rel="noreferrer"
                  title={it.actions.length ? `Инструкции: ${it.actions.join(", ")}` : undefined}
                >
                  <span className={`kind ${it.failed ? "failed" : d.kind}`} aria-hidden />
                  <span className="body">
                    <span className="what">{it.failed ? `Отклонено: ${d.text.toLowerCase()}` : d.text}</span>
                    <span className="meta">
                      {it.time ? ago(it.time) : "—"}
                      {it.signer && <> · {who(it.signer)}</>}
                    </span>
                  </span>
                  <span className="sig mono">
                    {shortKey(it.signature)} <span aria-hidden>↗</span>
                    <span className="sr-only"> — открыть в Solana Explorer</span>
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
