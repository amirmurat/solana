/**
 * Неделя 14. Демо-рынок для сайта: vault + свой пул Raydium CLMM, чтобы на Demo Day показать
 * не только депозит/вывод, но и swap и позицию в CLMM прямо из интерфейса.
 *
 *   1. TOKEN_A и TOKEN_B (6 знаков), по 1 000 000 админу (mint authority = админ → работает faucet);
 *   2. пул Raydium CLMM TOKEN_A / TOKEN_B, цена 1 (как в неделе 11);
 *   3. ликвидность кошелька админа в диапазоне 0.5–2 (иначе vault не с кем меняться);
 *   4. initialize_vault(TOKEN_A) + add_pair_token(TOKEN_B);
 *   5. app/src/vault-config.json (+ tokenMintB, poolId) и evidence/week14-market-setup.json.
 *
 *   PROGRAM_ID=<id> ANCHOR_WALLET=~/.config/solana/w14-admin.json npm run setup-market
 */
import * as anchor from "@coral-xyz/anchor";
import { BN } from "@coral-xyz/anchor";
import {
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createMint,
  getAssociatedTokenAddressSync,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";
import { PublicKey, SYSVAR_RENT_PUBKEY, SystemProgram } from "@solana/web3.js";
import { TickUtils, TxVersion } from "@raydium-io/raydium-sdk-v2";
import Decimal from "decimal.js";
import * as fs from "fs";
import * as path from "path";
import idlJson from "../app/src/idl/clmm_vault.json";
import { CLMM_PROGRAM_ID, createPool, loadAmmConfig, loadRaydium } from "./create-clmm-pool";
import { APP_CONFIG, devnetConnection, errorText, loadAdmin, programId } from "./w14-devnet";

const UNIT = 1_000_000;
const MINT_AMOUNT = 1_000_000 * UNIT;
const LP_AMOUNT = 10_000 * UNIT;
const explorer = (kind: string, id: string) => `https://explorer.solana.com/${kind}/${id}?cluster=devnet`;

async function main() {
  const admin = loadAdmin();
  const connection = await devnetConnection();
  const id = programId();
  if (!(await connection.getAccountInfo(id))?.executable) throw new Error(`Программа ${id.toBase58()} не найдена в devnet`);
  const sol = (await connection.getBalance(admin.publicKey)) / 1e9;
  console.log("Программа:", id.toBase58());
  console.log("Админ:", admin.publicKey.toBase58(), sol, "SOL");
  if (sol < 0.8) throw new Error("Нужно ≥ 0.8 SOL на кошельке админа (пул, ликвидность, vault)");

  // 1. Токены
  const tokenA = await createMint(connection, admin, admin.publicKey, null, 6);
  const tokenB = await createMint(connection, admin, admin.publicKey, null, 6);
  for (const mint of [tokenA, tokenB]) {
    const ata = await getOrCreateAssociatedTokenAccount(connection, admin, mint, admin.publicKey);
    await mintTo(connection, admin, mint, ata.address, admin, MINT_AMOUNT);
  }
  console.log("TOKEN_A:", tokenA.toBase58());
  console.log("TOKEN_B:", tokenB.toBase58());

  // 2. Пул Raydium CLMM, цена 1
  const raydium = await loadRaydium(connection, admin);
  const pool = await createPool(raydium, await loadAmmConfig(connection), tokenA, tokenB);
  console.log("Пул:", pool.poolId.toBase58(), explorer("tx", pool.txId));

  // 3. Ликвидность кошелька админа: 10 000 TOKEN_A (+ сколько нужно TOKEN_B) в диапазоне 0.5–2
  const { poolInfo, poolKeys } = await raydium.clmm.getPoolInfoFromRpc(pool.poolId.toBase58());
  const tickAt = (price: number) => TickUtils.getPriceAndTick({ poolInfo, price: new Decimal(price), baseIn: true }).tick;
  const aIsMintA = poolInfo.mintA.address === tokenA.toBase58();
  const lp = await raydium.clmm.openPositionFromBase({
    poolInfo,
    poolKeys,
    tickLower: tickAt(0.5),
    tickUpper: tickAt(2),
    base: aIsMintA ? "MintA" : "MintB",
    baseAmount: new BN(LP_AMOUNT),
    otherAmountMax: new BN(2 * LP_AMOUNT),
    ownerInfo: { useSOLBalance: false },
    nft2022: true,
    txVersion: TxVersion.LEGACY,
  } as any);
  const lpTx = (await lp.execute({ sendAndConfirm: true })).txId;
  console.log("Ликвидность админа:", explorer("tx", lpTx));

  // 4. Vault на TOKEN_A + пара TOKEN_B
  const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(admin), { commitment: "confirmed" });
  const program: any = new anchor.Program({ ...(idlJson as any), address: id.toBase58() } as anchor.Idl, provider);
  const seed = (s: string) => PublicKey.findProgramAddressSync([Buffer.from(s), tokenA.toBuffer()], id)[0];
  const feeWallet = getAssociatedTokenAddressSync(tokenA, admin.publicKey);
  const initSig = await program.methods
    .initializeVault()
    .accountsStrict({
      vaultState: seed("vault"),
      vaultTokenAccount: seed("vault_tokens"),
      shareMint: seed("share_mint"),
      tokenMint: tokenA,
      feeWallet,
      admin: admin.publicKey,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
      rent: SYSVAR_RENT_PUBKEY,
    })
    .preInstructions([createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, feeWallet, admin.publicKey, tokenA)])
    .rpc();
  const pairSig = await program.methods
    .addPairToken()
    .accountsStrict({
      vaultState: seed("vault"),
      tokenMintB: tokenB,
      vaultTokenAccountB: seed("vault_tokens_b"),
      admin: admin.publicKey,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
      rent: SYSVAR_RENT_PUBKEY,
    })
    .rpc();
  console.log("Vault:", seed("vault").toBase58());
  console.log("initialize_vault:", explorer("tx", initSig));
  console.log("add_pair_token:", explorer("tx", pairSig));

  // 5. Конфиг сайта
  const config = {
    rpcUrl: "https://api.devnet.solana.com",
    programId: id.toBase58(),
    tokenMint: tokenA.toBase58(),
    tokenSymbol: "TOKEN_A",
    tokenMintB: tokenB.toBase58(),
    tokenSymbolB: "TOKEN_B",
    poolId: pool.poolId.toBase58(),
    clmmProgram: CLMM_PROGRAM_ID.toBase58(),
    admin: admin.publicKey.toBase58(),
  };
  fs.writeFileSync(APP_CONFIG, JSON.stringify(config, null, 2) + "\n");
  console.log(`Готово: ${path.relative(process.cwd(), APP_CONFIG)}`);
  return {
    ...config,
    vault: seed("vault").toBase58(),
    signatures: { createPool: pool.txId, adminLiquidity: lpTx, initializeVault: initSig, addPairToken: pairSig },
    explorer: { pool: explorer("address", pool.poolId.toBase58()), vault: explorer("address", seed("vault").toBase58()) },
  };
}

main()
  .then((r) => {
    fs.mkdirSync(path.join(__dirname, "..", "evidence"), { recursive: true });
    fs.writeFileSync(path.join(__dirname, "..", "evidence", "week14-market-setup.json"), JSON.stringify(r, null, 2) + "\n");
  })
  .catch((e) => {
    console.error(errorText(e));
    process.exit(1);
  });
