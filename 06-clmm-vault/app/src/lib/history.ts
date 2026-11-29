// История vault с блокчейна: последние транзакции, где участвует VaultState.
// Тип действия берём из логов Anchor («Program log: Instruction: Deposit») нашей программы.
import type { Connection, PublicKey } from "@solana/web3.js";

export interface HistoryItem {
  signature: string;
  time: number | null; // unix, сек
  actions: string[]; // инструкции clmm_vault в порядке вызова (Swap + SyncVault = выход из рынка)
  signer: string;
  failed: boolean;
}

/** Инструкции нашей программы верхнего уровня из логов транзакции. */
export function instructionsFromLogs(logs: string[], programId: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let ours = false;
  for (const line of logs) {
    const invoke = line.match(/^Program (\w+) invoke \[(\d+)\]$/);
    if (invoke) {
      depth = Number(invoke[2]);
      if (depth === 1) ours = invoke[1] === programId; // CPI (глубина 2+) не меняет, чья инструкция снаружи
      continue;
    }
    if (/^Program \w+ (success|failed)/.test(line)) {
      depth = Math.max(0, depth - 1);
      if (depth === 0) ours = false;
      continue;
    }
    const m = ours && depth === 1 ? line.match(/^Program log: Instruction: (\w+)$/) : null;
    if (m) out.push(m[1]);
  }
  return out;
}

/** Шаг 1 (один запрос): подписи, время, успех — уже можно показать список со ссылками. */
export async function loadSignatures(connection: Connection, vaultState: PublicKey, limit = 8): Promise<HistoryItem[]> {
  const sigs = await connection.getSignaturesForAddress(vaultState, { limit });
  return sigs.map((s) => ({ signature: s.signature, time: s.blockTime ?? null, actions: [], signer: "", failed: !!s.err }));
}

/**
 * Шаг 2: что это было — по одной транзакции (публичный devnet режет пакеты и частые запросы).
 * Вызывающий решает, с какой паузой; ошибка одной транзакции не ломает остальные.
 */
export async function loadDetails(connection: Connection, item: HistoryItem, programId: PublicKey): Promise<HistoryItem> {
  const tx = await connection.getTransaction(item.signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
  if (!tx) return item;
  const keys = tx.transaction.message.getAccountKeys?.().staticAccountKeys ?? [];
  return {
    ...item,
    actions: tx.meta?.logMessages ? instructionsFromLogs(tx.meta.logMessages, programId.toBase58()) : [],
    signer: keys[0]?.toBase58() ?? "",
  };
}

/** Человеческое название действия для ленты. */
export type ActionKind = "in" | "out" | "market" | "other";

export function describeActions(actions: string[]): { kind: ActionKind; text: string } {
  if (actions.length === 0) return { kind: "other", text: "Транзакция с vault" };
  const has = (n: string) => actions.includes(n);
  if (has("Swap") && has("SyncVault")) return { kind: "market", text: "Выход из рынка: swap B→A + sync_vault" };
  const first = actions[0];
  const map: Record<string, { kind: ActionKind; text: string }> = {
    InitializeVault: { kind: "other", text: "Vault создан" },
    AddPairToken: { kind: "other", text: "Подключена пара TOKEN_B" },
    CreateUserCard: { kind: "in", text: "Создана карточка пользователя" },
    Deposit: { kind: "in", text: "Депозит" },
    Withdraw: { kind: "out", text: "Вывод" },
    WithdrawAll: { kind: "out", text: "Вывод всего" },
    CloseUserCard: { kind: "out", text: "Карточка закрыта, рента возвращена" },
    SetPaused: { kind: "other", text: "Пауза переключена" },
    Swap: { kind: "market", text: "Swap через Raydium" },
    OpenPosition: { kind: "market", text: "Открыта позиция в CLMM" },
    IncreaseLiquidity: { kind: "market", text: "Ликвидность добавлена" },
    CollectFees: { kind: "market", text: "Собраны комиссии позиции" },
    ClosePosition: { kind: "market", text: "Позиция закрыта" },
    SyncVault: { kind: "market", text: "sync_vault: учёт пересчитан" },
  };
  return (first && map[first]) || { kind: "other", text: first };
}
