// Рынок vault (недели 12–13) для сайта: swap через Raydium CLMM, позиция, комиссии, выход из рынка.
// Котировки и tick arrays считает Raydium SDK (тот же расчёт, что в tests/raydium.ts).
// Модуль тяжёлый (SDK), поэтому App грузит его лениво — пользователю без админки он не нужен.
// Без import.meta: тот же код гоняет devnet-сценарий из Node (src/e2e/market.e2e.test.ts).
import { AnchorProvider, BN, Program, type Idl } from "@coral-xyz/anchor";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { AccountMeta, ComputeBudgetProgram, Connection, Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import {
  DEV_API_URLS,
  PoolUtils,
  PositionInfoLayout,
  Raydium,
  TickUtils,
  TxVersion,
  getPdaExBitmapAccount,
  getPdaPersonalPositionAddress,
  getPdaTickArrayAddress,
} from "@raydium-io/raydium-sdk-v2";
import Decimal from "decimal.js";
import idlJson from "../idl/clmm_vault.json";
import { tokenBalance } from "./balance";
import type { Signer } from "./client";
import { vaultAddresses } from "./pda";

export const CLMM_PROGRAM_ID = new PublicKey("DRayAUgENGQBKVaX8owNhgzkEDyoHTGVEGHVJT1E9pfH"); // Raydium CLMM, devnet
const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
export const U64_MAX = BigInt("18446744073709551615"); // swap: «весь баланс на момент исполнения»
export const SLIPPAGE = 0.01; // 1% — минимум на выходе swap = котировка − 1%

export interface PositionView {
  nftMint: PublicKey;
  tickLower: number;
  tickUpper: number;
  priceLower: number; // TOKEN_B за 1 TOKEN_A
  priceUpper: number;
  liquidity: bigint;
  inRange: boolean;
}

export interface MarketView {
  price: number; // TOKEN_B за 1 TOKEN_A в пуле сейчас
  tickCurrent: number;
  vaultA: bigint; // реальные балансы vault
  vaultB: bigint;
  totalFeesA: bigint; // счётчики комиссий из VaultState (доп. задание 9)
  totalFeesB: bigint;
  inMarket: boolean;
  position: PositionView | null;
  admin: PublicKey;
  adminA: bigint; // кошелёк админа (для «трейдеров»)
  adminB: bigint;
}

export interface SwapQuote {
  amountIn: bigint;
  amountOut: bigint;
  minAmountOut: bigint;
  priceImpact: number; // %
}

const big = (x: { toString(): string }) => BigInt(x.toString());
const bn = (x: bigint) => new BN(x.toString());
const writable = (pubkey: PublicKey): AccountMeta => ({ pubkey, isSigner: false, isWritable: true });
const cu = () => ComputeBudgetProgram.setComputeUnitLimit({ units: 1_000_000 });

export function makeMarket(connection: Connection, programId: PublicKey, mintA: PublicKey, mintB: PublicKey, poolId: PublicKey) {
  const idl = { ...(idlJson as unknown as Idl), address: programId.toBase58() } as Idl;
  const addr = vaultAddresses(programId, mintA);
  const vaultB = PublicKey.findProgramAddressSync([Buffer.from("vault_tokens_b"), mintA.toBuffer()], programId)[0];
  const exBitmap = getPdaExBitmapAccount(CLMM_PROGRAM_ID, poolId).publicKey;

  const programFor = (w: Signer) => new Program(idl, new AnchorProvider(connection, w as any, { commitment: "confirmed" }));
  const readProgram = programFor({
    publicKey: Keypair.generate().publicKey,
    signTransaction: () => Promise.reject(new Error("Подключите кошелёк")),
    signAllTransactions: () => Promise.reject(new Error("Подключите кошелёк")),
  });

  // Raydium SDK: один экземпляр на кошелёк (для «трейдеров» SDK сам подписывает свою транзакцию)
  const sdk = new Map<string, Promise<Raydium>>();
  function raydium(w?: Signer): Promise<Raydium> {
    const key = w ? w.publicKey.toBase58() : "read";
    if (!sdk.has(key)) {
      const p = Raydium.load({
        connection,
        owner: w?.publicKey,
        signAllTransactions: w ? (txs: any[]) => w.signAllTransactions(txs) : undefined,
        cluster: "devnet",
        disableFeatureCheck: true,
        disableLoadToken: true,
        blockhashCommitment: "confirmed",
        urlConfigs: DEV_API_URLS,
      } as any);
      p.catch(() => sdk.delete(key));
      sdk.set(key, p);
    }
    return sdk.get(key)!;
  }

  // Пул + tick arrays — самый «дорогой» запрос к RPC. Одно действие (котировка, swap, sync) читает его
  // несколько раз подряд: кэшируем на 4 с, чтобы публичный devnet не отвечал 429.
  type PoolRpc = Awaited<ReturnType<Raydium["clmm"]["getPoolInfoFromRpc"]>>;
  let poolCache: { at: number; value: Promise<PoolRpc> } | null = null;
  const pool = (): Promise<PoolRpc> => {
    if (!poolCache || Date.now() - poolCache.at > 4_000) {
      const value = raydium().then((r) => r.clmm.getPoolInfoFromRpc(poolId.toBase58()));
      value.catch(() => (poolCache = null));
      poolCache = { at: Date.now(), value };
    }
    return poolCache.value;
  };
  const invalidate = () => (poolCache = null);
  // Пул сортирует токены по адресу: mintA пула может оказаться нашим TOKEN_B
  const aIsPoolA = (info: { mintA: { address: string } }) => info.mintA.address === mintA.toBase58();
  const priceAB = (info: any) => (aIsPoolA(info) ? Number(info.price) : 1 / Number(info.price));

  function tickToPriceAB(info: any, tick: number): number {
    const p = TickUtils.getTickPrice({ poolInfo: info, tick, baseIn: true }).price.toNumber();
    return aIsPoolA(info) ? p : 1 / p;
  }

  async function readPosition(nftMint: PublicKey, info: any, tickCurrent: number): Promise<PositionView | null> {
    const acc = await connection.getAccountInfo(getPdaPersonalPositionAddress(CLMM_PROGRAM_ID, nftMint).publicKey);
    if (!acc) return null;
    const p = PositionInfoLayout.decode(acc.data);
    const [l, u] = [tickToPriceAB(info, p.tickLower), tickToPriceAB(info, p.tickUpper)];
    return {
      nftMint,
      tickLower: p.tickLower,
      tickUpper: p.tickUpper,
      priceLower: Math.min(l, u),
      priceUpper: Math.max(l, u),
      liquidity: big(p.liquidity),
      inRange: tickCurrent >= p.tickLower && tickCurrent < p.tickUpper,
    };
  }

  async function load(): Promise<MarketView> {
    const [{ poolInfo: info, computePoolInfo }, state] = await Promise.all([
      pool(),
      (readProgram.account as any).vaultState.fetch(addr.vaultState),
    ]);
    // vault хранит токены на PDA-аккаунтах (не ATA) — читаем их напрямую
    const [realA, realB, adminA, adminB] = await Promise.all([
      connection.getTokenAccountBalance(addr.vaultTokenAccount).then((r) => BigInt(r.value.amount)),
      connection.getTokenAccountBalance(vaultB).then((r) => BigInt(r.value.amount)),
      tokenBalance(connection, state.admin, mintA),
      tokenBalance(connection, state.admin, mintB),
    ]);
    const positionMint: PublicKey = state.positionNftMint;
    const tickCurrent = computePoolInfo.tickCurrent;
    return {
      price: priceAB(info),
      tickCurrent,
      vaultA: realA,
      vaultB: realB,
      totalFeesA: big(state.totalFeesA),
      totalFeesB: big(state.totalFeesB),
      inMarket: state.inMarket,
      position: positionMint.equals(PublicKey.default) ? null : await readPosition(positionMint, info, tickCurrent),
      admin: state.admin,
      adminA,
      adminB,
    };
  }

  /** Котировка swap внутри пула: сколько выйдет и минимум с учётом SLIPPAGE. */
  async function quote(input: PublicKey, amountIn: bigint) {
    const r = await raydium();
    const { poolInfo: info, poolKeys, computePoolInfo, tickData } = await pool();
    const out = info.mintA.address === input.toBase58() ? info.mintB : info.mintA;
    const res = PoolUtils.computeAmountOutFormat({
      poolInfo: computePoolInfo,
      tickArrayCache: tickData[poolId.toBase58()],
      amountIn: bn(amountIn),
      tokenOut: out,
      slippage: SLIPPAGE,
      epochInfo: await r.fetchEpochInfo(),
    } as any);
    const view: SwapQuote = {
      amountIn,
      amountOut: big(res.amountOut.amount.raw),
      minAmountOut: big(res.minAmountOut.amount.raw),
      priceImpact: Number(res.priceImpact.toFixed(4)), // Percent SDK: toFixed уже в процентах
    };
    return { info, poolKeys, computePoolInfo, res, view };
  }

  const quoteSwap = async (amountIn: bigint, aToB: boolean) => (await quote(aToB ? mintA : mintB, amountIn)).view;

  /** vault::swap. amountIn = U64_MAX → весь баланс входного токена (quoteAmount — для котировки). */
  async function swapBuilder(w: Signer, amountIn: bigint, aToB: boolean, quoteAmount = amountIn) {
    const input = aToB ? mintA : mintB;
    const output = aToB ? mintB : mintA;
    const { info, poolKeys, computePoolInfo, res, view } = await quote(input, quoteAmount);
    const poolVault = (m: PublicKey) => new PublicKey(info.mintA.address === m.toBase58() ? poolKeys.vault.A : poolKeys.vault.B);
    const builder = (programFor(w).methods as any)
      .swap(bn(amountIn), bn(view.minAmountOut), aToB)
      .accountsStrict({
        admin: w.publicKey,
        vaultState: addr.vaultState,
        vaultTokenAccount: addr.vaultTokenAccount,
        vaultTokenAccountB: vaultB,
        ammConfig: new PublicKey(poolKeys.config.id),
        poolState: poolId,
        inputVault: poolVault(input),
        outputVault: poolVault(output),
        observationState: computePoolInfo.observationId,
        inputVaultMint: input,
        outputVaultMint: output,
        clmmProgram: CLMM_PROGRAM_ID,
        tokenProgram: TOKEN_PROGRAM_ID,
        tokenProgram2022: TOKEN_2022_PROGRAM_ID,
        memoProgram: MEMO_PROGRAM_ID,
      })
      .remainingAccounts([writable(exBitmap), ...res.remainingAccounts.map(writable)])
      .preInstructions([cu()]);
    return { builder, quote: view };
  }

  const syncBuilder = (w: Signer) =>
    (programFor(w).methods as any).syncVault().accountsStrict({
      admin: w.publicKey,
      vaultState: addr.vaultState,
      vaultTokenAccount: addr.vaultTokenAccount,
      vaultTokenAccountB: vaultB,
    });

  /** Аккаунты позиции vault для collect_fees / close_position. */
  async function positionAccounts(w: Signer, p: PositionView) {
    const { poolKeys } = await pool();
    const startIndex = (t: number) => TickUtils.getTickArrayStartIndexByTick(t, poolKeys.config.tickSpacing);
    return {
      admin: w.publicKey,
      vaultState: addr.vaultState,
      vaultTokenAccount: addr.vaultTokenAccount,
      vaultTokenAccountB: vaultB,
      poolState: poolId,
      positionNftMint: p.nftMint,
      positionNftAccount: getAssociatedTokenAddressSync(p.nftMint, addr.vaultState, true, TOKEN_2022_PROGRAM_ID),
      personalPosition: getPdaPersonalPositionAddress(CLMM_PROGRAM_ID, p.nftMint).publicKey,
      tokenVault0: new PublicKey(poolKeys.vault.A),
      tokenVault1: new PublicKey(poolKeys.vault.B),
      tickArrayLower: getPdaTickArrayAddress(CLMM_PROGRAM_ID, poolId, startIndex(p.tickLower)).publicKey,
      tickArrayUpper: getPdaTickArrayAddress(CLMM_PROGRAM_ID, poolId, startIndex(p.tickUpper)).publicKey,
      vault0Mint: new PublicKey(poolKeys.mintA.address),
      vault1Mint: new PublicKey(poolKeys.mintB.address),
      clmmProgram: CLMM_PROGRAM_ID,
      tokenProgram: TOKEN_PROGRAM_ID,
      tokenProgram2022: TOKEN_2022_PROGRAM_ID,
      memoProgram: MEMO_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    };
  }

  async function currentPosition(): Promise<PositionView> {
    const m = await load();
    if (!m.position) throw new Error("У vault нет открытой позиции.");
    return m.position;
  }

  /**
   * Диапазон позиции вокруг текущей цены: ±widthPct%. Тики выровнены по tick spacing пула.
   * Возвращает и цены (TOKEN_B за TOKEN_A) для превью.
   */
  async function rangeAround(widthPct: number) {
    const { poolInfo: info } = await pool();
    const price = priceAB(info);
    // TickUtils ждёт цену mintB/mintA пула
    const toPool = (p: number) => (aIsPoolA(info) ? p : 1 / p);
    const tick = (p: number) => TickUtils.getPriceAndTick({ poolInfo: info, price: new Decimal(toPool(p)), baseIn: true }).tick;
    const t1 = tick(price * (1 - widthPct / 100));
    const t2 = tick(price * (1 + widthPct / 100));
    const [tickLower, tickUpper] = [Math.min(t1, t2), Math.max(t1, t2)];
    return { info, tickLower, tickUpper, priceLower: tickToPriceAB(info, tickLower), priceUpper: tickToPriceAB(info, tickUpper) };
  }

  /**
   * Сколько токенов уйдёт в позицию: почти всё (98%) того токена, которого «не хватит» первым.
   * Raydium считает ликвидность от base-суммы и берёт другую не больше amount_*_max.
   */
  async function planPosition(widthPct: number) {
    const r = await raydium();
    const m = await load();
    const range = await rangeAround(widthPct);
    const { info } = range;
    const aPool0 = aIsPoolA(info);
    const [bal0, bal1] = aPool0 ? [m.vaultA, m.vaultB] : [m.vaultB, m.vaultA];
    const epochInfo = await r.fetchEpochInfo();
    const need = async (base0: boolean, amount: bigint) => {
      const res = await PoolUtils.getLiquidityAmountOutFromAmountIn({
        poolInfo: info,
        inputA: base0,
        tickLower: range.tickLower,
        tickUpper: range.tickUpper,
        amount: bn(amount),
        slippage: 0,
        add: true,
        epochInfo,
        amountHasFee: true,
      } as any);
      return { amount0: big(res.amountA.amount), amount1: big(res.amountB.amount) };
    };
    const use = (x: bigint) => (x * 98n) / 100n;
    let base0 = true;
    let plan = bal0 > 0n ? await need(true, use(bal0)) : null;
    if (!plan || plan.amount1 > bal1) {
      base0 = false;
      plan = bal1 > 0n ? await need(false, use(bal1)) : null;
    }
    if (!plan || plan.amount0 > bal0 || (plan.amount0 === 0n && plan.amount1 === 0n)) {
      throw new Error("В vault нет токенов для позиции. Сначала пользователи вносят TOKEN_A, потом админ делает swap.");
    }
    const [usesA, usesB] = aPool0 ? [plan.amount0, plan.amount1] : [plan.amount1, plan.amount0];
    return { ...range, base0, amount0Max: bal0, amount1Max: bal1, baseAmount: base0 ? use(bal0) : use(bal1), usesA, usesB };
  }

  const api = {
    poolId,
    vaultTokenAccountB: vaultB,
    load,
    quoteSwap,
    planPosition,

    /** Админ: обмен части TOKEN_A на TOKEN_B (не больше 50% за раз) или B → A. */
    swap: async (w: Signer, amountIn: bigint, aToB: boolean): Promise<string> => (await swapBuilder(w, amountIn, aToB)).builder.rpc(),

    /** Админ: открыть позицию vault в диапазоне ±widthPct% от текущей цены. */
    openPosition: async (w: Signer, widthPct: number): Promise<string> => {
      const plan = await planPosition(widthPct);
      const nft = Keypair.generate();
      const { poolKeys } = await pool();
      const startIndex = (t: number) => TickUtils.getTickArrayStartIndexByTick(t, poolKeys.config.tickSpacing);
      const [amount0, amount1] = plan.base0 ? [plan.baseAmount, plan.amount1Max] : [plan.amount0Max, plan.baseAmount];
      return (programFor(w).methods as any)
        .openPosition(plan.tickLower, plan.tickUpper, startIndex(plan.tickLower), startIndex(plan.tickUpper), bn(amount0), bn(amount1), plan.base0)
        .accountsPartial({
          admin: w.publicKey,
          vaultState: addr.vaultState,
          vaultTokenAccount: addr.vaultTokenAccount,
          vaultTokenAccountB: vaultB,
          poolState: poolId,
          positionNftMint: nft.publicKey,
          positionNftAccount: getAssociatedTokenAddressSync(nft.publicKey, addr.vaultState, true, TOKEN_2022_PROGRAM_ID),
          personalPosition: getPdaPersonalPositionAddress(CLMM_PROGRAM_ID, nft.publicKey).publicKey,
          tickArrayLower: getPdaTickArrayAddress(CLMM_PROGRAM_ID, poolId, startIndex(plan.tickLower)).publicKey,
          tickArrayUpper: getPdaTickArrayAddress(CLMM_PROGRAM_ID, poolId, startIndex(plan.tickUpper)).publicKey,
          tokenVault0: new PublicKey(poolKeys.vault.A),
          tokenVault1: new PublicKey(poolKeys.vault.B),
          vault0Mint: new PublicKey(poolKeys.mintA.address),
          vault1Mint: new PublicKey(poolKeys.mintB.address),
        })
        .remainingAccounts([writable(exBitmap)])
        .preInstructions([cu()])
        .signers([nft])
        .rpc();
    },

    /** Админ: забрать накопленные комиссии позиции (ликвидность остаётся в пуле). */
    collectFees: async (w: Signer): Promise<string> =>
      (programFor(w).methods as any)
        .collectFees()
        .accountsStrict(await positionAccounts(w, await currentPosition()))
        .remainingAccounts([writable(exBitmap)])
        .preInstructions([cu()])
        .rpc(),

    /** Админ: закрыть позицию — комиссии и ликвидность возвращаются в vault, рента — админу. */
    closePosition: async (w: Signer): Promise<string> =>
      (programFor(w).methods as any)
        .closePosition(new BN(0), new BN(0))
        .accountsStrict(await positionAccounts(w, await currentPosition()))
        .remainingAccounts([writable(exBitmap)])
        .preInstructions([cu()])
        .rpc(),

    /**
     * Админ: выйти из рынка одной транзакцией — swap всего TOKEN_B → TOKEN_A и sync_vault.
     * После этого total_tokens = реальный баланс, пользователи снова вносят и выводят.
     */
    exitMarket: async (w: Signer): Promise<string> => {
      const m = await load();
      if (m.position) throw new Error("Сначала закройте позицию.");
      if (m.vaultB === 0n) return syncBuilder(w).rpc();
      const { builder } = await swapBuilder(w, U64_MAX, false, m.vaultB);
      return builder.postInstructions([await syncBuilder(w).instruction()]).rpc();
    },

    /**
     * «Трейдеры» для демо: кошелёк админа (не vault) торгует в пуле туда и обратно,
     * чтобы позиция vault заработала комиссии. Две транзакции Raydium SDK.
     */
    simulateTraders: async (w: Signer, amount: bigint): Promise<string> => {
      const r = await raydium(w);
      let last = "";
      for (const input of [mintA, mintB]) {
        const { info, poolKeys, computePoolInfo, res } = await quote(input, amount);
        const { execute } = await r.clmm.swap({
          poolInfo: info,
          poolKeys,
          inputMint: input,
          amountIn: bn(amount),
          amountOutMin: res.minAmountOut.amount.raw,
          observationId: computePoolInfo.observationId,
          ownerInfo: { useSOLBalance: false },
          remainingAccounts: res.remainingAccounts,
          txVersion: TxVersion.LEGACY,
        } as any);
        last = (await execute({ sendAndConfirm: true })).txId;
        invalidate(); // второй swap котируем по пулу ПОСЛЕ первого, иначе InvalidFirstTickArrayAccount
        // SDK не бросает исключение, если транзакция упала в сети, — проверяем сами
        const status = (await connection.getSignatureStatus(last, { searchTransactionHistory: true })).value;
        if (status?.err) {
          const e: any = new Error("Сделка трейдера не прошла в сети. Обновите страницу и запустите торговлю ещё раз.");
          e.detail = status.err; // сырой код — в консоль, не на экран
          console.error("trader swap failed", status.err);
          e.signature = last;
          throw e;
        }
      }
      return last;
    },
  };

  // После любой транзакции состояние пула другое — следующий load() должен читать заново
  const after =
    <A extends unknown[]>(f: (...a: A) => Promise<string>) =>
    (...a: A) =>
      f(...a).finally(invalidate);
  return {
    ...api,
    swap: after(api.swap),
    openPosition: after(api.openPosition),
    collectFees: after(api.collectFees),
    closePosition: after(api.closePosition),
    exitMarket: after(api.exitMarket),
    simulateTraders: after(api.simulateTraders),
  };
}

export type Market = ReturnType<typeof makeMarket>;
