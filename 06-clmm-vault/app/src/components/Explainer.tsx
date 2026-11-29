// «Как это работает на Solana» — коротко для зала и шпаргалка для команды.
import type { PublicKey } from "@solana/web3.js";
import { shortKey } from "../lib/format";

interface Props {
  programId: PublicKey;
  vaultState: PublicKey;
  tokenMint: PublicKey;
  poolId: PublicKey | null;
  explorer: (kind: "tx" | "address", id: string) => string;
}

const Addr = ({ label, id, explorer }: { label: string; id: PublicKey; explorer: Props["explorer"] }) => (
  <span>
    {label}:{" "}
    <a className="mono" href={explorer("address", id.toBase58())} target="_blank" rel="noreferrer">
      {shortKey(id.toBase58())} ↗
    </a>
  </span>
);

export function Explainer(p: Props) {
  return (
    <details className="explain">
      <summary>
        <span>Как это работает на Solana</span>
        <span className="summary-hint" aria-hidden>
          <svg className="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </span>
      </summary>
      <div className="explain-grid">
        <div>
          <b>1. Программа на Anchor</b>
          Вся логика — смарт-контракт <span className="mono">clmm_vault</span> (Rust + Anchor). Сайт только собирает транзакции, Phantom их
          подписывает, решение принимает программа.
        </div>
        <div>
          <b>2. PDA вместо владельца</b>
          Vault, его токен-аккаунты и карточки пользователей — адреса PDA (из seeds). У них нет приватного ключа: деньгами может
          распоряжаться только сама программа.
        </div>
        <div>
          <b>3. Share-токены (SPL)</b>
          За депозит программа выпускает shares — долю в vault. При выводе shares сжигаются, а токены возвращаются по текущей цене
          share. Комиссия депозита 1%.
        </div>
        <div>
          <b>4. CPI в Token Program</b>
          Перевод из vault пользователю подписывает PDA (invoke_signed). Поэтому вывести чужие деньги нельзя — подпись есть только у
          программы.
        </div>
        <div>
          <b>5. CPI в Raydium CLMM</b>
          Админ не получает деньги в руки: swap и позиция в пуле — это вызовы Raydium из нашей программы. Позиция (NFT) принадлежит
          PDA vault.
        </div>
        <div>
          <b>6. Защиты в контракте</b>
          Не больше 50% за один swap, minimum out (slippage), пауза, запрет депозитов/вывода пока деньги в рынке, sync_vault
          пересчитывает учёт по реальному балансу.
        </div>
      </div>
      <div className="addr-row">
        <Addr label="Программа" id={p.programId} explorer={p.explorer} />
        <Addr label="Vault (PDA)" id={p.vaultState} explorer={p.explorer} />
        <Addr label="Токен" id={p.tokenMint} explorer={p.explorer} />
        {p.poolId && <Addr label="Пул Raydium" id={p.poolId} explorer={p.explorer} />}
      </div>
    </details>
  );
}
