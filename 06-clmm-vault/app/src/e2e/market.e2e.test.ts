/**
 * Неделя 14 + 12–13. Полный цикл Demo Day на настоящем devnet тем же кодом, что кнопки сайта
 * (lib/client.ts для пользователя, lib/market.ts для админа):
 *   пользователь вносит 100 TOKEN_A → админ: swap A→B → позиция в CLMM → трейдеры торгуют →
 *   collect_fees → close_position → выход из рынка (swap B→A + sync_vault) → пользователь выводит всё.
 * Плюс реальные отказы: SwapTooLarge (> 50% за раз), InMarket (депозит, пока деньги в рынке).
 * Подписи и ссылки Explorer → ../evidence/week14-market-e2e.json.
 *
 *   DEVNET_ADMIN_KEYPAIR=~/.config/solana/w14-admin.json yarn e2e:devnet
 *
 * Нужен демо-рынок (npm run setup-market): в vault-config.json есть tokenMintB и poolId.
 */
import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createMintToInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import cfg from "../vault-config.json";
import { makeClient } from "../lib/client";
import { anchorErrorName } from "../lib/errors";
import { makeMarket } from "../lib/market";
import { quoteWithdraw } from "../lib/math";
import { keypairSigner } from "../lib/wallet";

const env = (globalThis as any).process.env as Record<string, string | undefined>;
const RPC = env.DEVNET_RPC ?? "https://api.devnet.solana.com";
const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const ADMIN = (env.DEVNET_ADMIN_KEYPAIR ?? "~/.config/solana/id.json").replace(/^~/, os.homedir());
const OUT = path.resolve(__dirname, "../../../evidence/week14-market-e2e.json");
const UNIT = 1_000_000n;
const explorer = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
const c = cfg as typeof cfg & { tokenMintB?: string; poolId?: string };

describe.runIf(!!c.programId && !!c.tokenMintB && !!c.poolId)("devnet: рынок vault (swap, позиция, комиссии)", () => {
  it("проходит цикл Demo Day", { timeout: 600_000 }, async () => {
    const connection = new Connection(RPC, "confirmed");
    expect(await connection.getGenesisHash()).toBe(DEVNET_GENESIS);

    const admin = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(ADMIN, "utf8"))));
    const programId = new PublicKey(c.programId);
    const mintA = new PublicKey(c.tokenMint);
    const mintB = new PublicKey(c.tokenMintB!);
    const client = makeClient(connection, programId, mintA);
    const market = makeMarket(connection, programId, mintA, mintB, new PublicKey(c.poolId!));
    const vault0 = await client.loadVault();
    expect(vault0?.admin.toBase58()).toBe(admin.publicKey.toBase58());

    const adminW = keypairSigner(admin);
    const user = Keypair.generate();
    const userW = keypairSigner(user);
    const steps: { step: string; signature: string; explorer: string; note?: string }[] = [];
    const rejected: { action: string; error: string }[] = [];
    const log = (step: string, signature: string, note?: string) => {
      steps.push({ step, signature, explorer: explorer(signature), ...(note ? { note } : {}) });
      console.log(step, explorer(signature), note ?? "");
    };
    const expectRejected = async (action: string, fn: () => Promise<unknown>, code: string) => {
      const err = await fn().then(
        () => null,
        (e) => e,
      );
      expect(err, `${action} должен упасть`).not.toBeNull();
      expect(anchorErrorName(err)).toBe(code);
      rejected.push({ action, error: code });
    };

    // Пользователь: 0.03 SOL и 100 TOKEN_A от админа (mint authority), карточка, депозит
    const userAta = getAssociatedTokenAddressSync(mintA, user.publicKey);
    log(
      "faucet (100 TOKEN_A, 0.03 SOL)",
      await sendAndConfirmTransaction(
        connection,
        new Transaction().add(
          SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: user.publicKey, lamports: 0.03 * LAMPORTS_PER_SOL }),
          createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, userAta, user.publicKey, mintA),
          createMintToInstruction(mintA, userAta, admin.publicKey, 100n * UNIT),
        ),
        [admin],
        { commitment: "confirmed" },
      ),
    );
    log("create_user_card", await client.createCard(userW));
    log("deposit 100 TOKEN_A", await client.deposit(userW, 100n * UNIT, vault0!.feeWallet));

    // Админ: swap. Больше 50% TOKEN_A за раз контракт не даёт
    const before = await market.load();
    await expectRejected("swap > 50% TOKEN_A", () => market.swap(adminW, before.vaultA / 2n + 1n, true), "SwapTooLarge");
    const q = await market.quoteSwap(40n * UNIT, true);
    log("swap 40 TOKEN_A → TOKEN_B", await market.swap(adminW, 40n * UNIT, true), `котировка ${q.amountOut}, минимум ${q.minAmountOut}`);
    let m = await market.load();
    expect(m.inMarket).toBe(true);
    expect(m.vaultB).toBeGreaterThanOrEqual(q.minAmountOut);
    await expectRejected("deposit пока vault в рынке", () => client.deposit(userW, 1n * UNIT, vault0!.feeWallet), "InMarket");

    // Позиция ±20% вокруг цены
    log("open_position ±20%", await market.openPosition(adminW, 20));
    m = await market.load();
    expect(m.position?.inRange).toBe(true);

    // Трейдеры торгуют → позиция зарабатывает комиссии
    log("трейдеры: 1000 A→B и 1000 B→A (кошелёк админа)", await market.simulateTraders(adminW, 1000n * UNIT));
    log("collect_fees", await market.collectFees(adminW));
    m = await market.load();
    expect(m.totalFeesA + m.totalFeesB).toBeGreaterThan(0n);
    const fees = { totalFeesA: m.totalFeesA.toString(), totalFeesB: m.totalFeesB.toString() };

    log("close_position", await market.closePosition(adminW));
    log("swap всё B→A + sync_vault (одна транзакция)", await market.exitMarket(adminW));
    m = await market.load();
    expect(m.inMarket).toBe(false);
    expect(m.vaultB).toBe(0n);

    // Пользователь выводит всё по новой цене share
    const v = (await client.loadVault())!;
    const u = await client.loadUser(user.publicKey);
    const out = quoteWithdraw(u.shares, v.totalTokens, v.totalShares);
    log("withdraw_all", await client.withdrawAll(userW, out), `получено ${out} (внесено 99000000 после комиссии 1%)`);

    fs.writeFileSync(
      OUT,
      JSON.stringify(
        {
          cluster: "devnet",
          date: new Date().toISOString(),
          programId: programId.toBase58(),
          tokenMint: mintA.toBase58(),
          tokenMintB: mintB.toBase58(),
          poolId: c.poolId,
          vault: client.addresses.vaultState.toBase58(),
          user: user.publicKey.toBase58(),
          signer: "Keypair (headless, тот же lib/client.ts и lib/market.ts, что у кнопок сайта)",
          steps,
          rejectedAsExpected: rejected,
          fees,
          userReceived: out.toString(),
        },
        null,
        2,
      ) + "\n",
    );
  });
});
