// Рынок Raydium для схемы «Где деньги» и панели админа. market.ts (Raydium SDK) грузится лениво.
// Перечитываем после каждого действия (version) и раз в 30 с — пул «дороже» vault, чаще = 429 на публичном devnet.
import { useEffect, useState } from "react";
import type { Connection, PublicKey } from "@solana/web3.js";
import { describeError } from "../lib/errors";
import type { Market, MarketView } from "../lib/market";

export interface MarketConfig {
  connection: Connection;
  programId: PublicKey;
  mintA: PublicKey;
  mintB: PublicKey;
  poolId: PublicKey;
}

export function useMarket(cfg: MarketConfig | null, version: number) {
  const [market, setMarket] = useState<Market | null>(null);
  const [view, setView] = useState<MarketView | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!cfg) return;
    let alive = true;
    import("../lib/market")
      .then(({ makeMarket }) => alive && setMarket(makeMarket(cfg.connection, cfg.programId, cfg.mintA, cfg.mintB, cfg.poolId)))
      .catch((e) => alive && setError(describeError(e)));
    return () => {
      alive = false;
    };
    // конфиг статичен (vault-config.json)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!cfg]);

  useEffect(() => {
    if (!market) return;
    let alive = true;
    let retry: ReturnType<typeof setTimeout>;
    const load = (attempt = 0) =>
      market
        .load()
        .then((v) => alive && (setView(v), setError("")))
        .catch((e) => {
          if (!alive) return;
          const text = describeError(e);
          // 429 публичного devnet — повторяем сами, не показывая ошибку, пока есть старые данные
          if (/429|лимит/i.test(text) && attempt < 5) retry = setTimeout(() => load(attempt + 1), 4000 * (attempt + 1));
          else setError(text);
        });
    load();
    const t = setInterval(() => load(), 30_000);
    return () => {
      alive = false;
      clearInterval(t);
      clearTimeout(retry);
    };
  }, [market, version]);

  return { market, view, error };
}
