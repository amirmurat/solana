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
    const load = () =>
      market
        .load()
        .then((v) => alive && (setView(v), setError("")))
        .catch((e) => alive && setError(describeError(e)));
    load();
    const t = setInterval(load, 30_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [market, version]);

  return { market, view, error };
}
