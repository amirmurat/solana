import { useState } from "react";
import { formatAmount, parseAmount } from "../lib/amount";
import { shortAmount } from "../lib/format";

/** Превью по формулам контракта: строки разбивки или причина, по которой контракт откажет. */
export type Preview = { ok: true; rows: [string, string][] } | { ok: false; error: string };

interface Props {
  label: string; // «Сколько внести»
  unit: string; // TOKEN_A или shares
  decimals: number;
  max: bigint; // сколько есть у пользователя
  preview: (amount: bigint) => Preview;
  /** Если задано — форма выключена, текст объясняет почему. */
  blockedReason?: string;
  busy: boolean;
  submitLabel: string;
  idleHint: string; // что показать, пока ничего не введено
  onSubmit: (amount: bigint) => Promise<boolean>;
}

export function ActionForm(p: Props) {
  const [text, setText] = useState("");

  let amount: bigint | null = null;
  let message = "";
  let bad = false;
  let rows: [string, string][] = [];
  if (text.trim()) {
    try {
      amount = parseAmount(text, p.decimals);
      if (amount === 0n) [bad, message] = [true, "Сумма должна быть больше нуля"];
      else if (amount > p.max) [bad, message] = [true, `У вас только ${formatAmount(p.max, p.decimals)} ${p.unit}`];
      else {
        // контракт всё равно откажет — не отправляем пользователя подписывать зря
        const pv = p.preview(amount);
        if (pv.ok) rows = pv.rows;
        else [bad, message] = [true, pv.error];
      }
    } catch (e: any) {
      [bad, message] = [true, e.message];
    }
  }
  const blocked = !!p.blockedReason || p.busy;
  const ready = amount !== null && !bad && !blocked;

  return (
    <form
      className="action"
      onSubmit={async (e) => {
        e.preventDefault();
        if (ready && (await p.onSubmit(amount!))) setText("");
      }}
    >
      <div className="field-label">
        <span>{p.label}</span>
        <button type="button" disabled={blocked || p.max === 0n} onClick={() => setText(formatAmount(p.max, p.decimals))}>
          Макс: {shortAmount(p.max, p.decimals)} {p.unit}
        </button>
      </div>
      <div className="row">
        <input
          inputMode="decimal"
          placeholder="0"
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={blocked}
          aria-label={`${p.label}, ${p.unit}`}
        />
        <span className="muted" style={{ minWidth: 70 }}>{p.unit}</span>
      </div>
      <div className={`breakdown ${p.blockedReason || bad ? "bad" : ""}`}>
        {p.blockedReason ? (
          p.blockedReason
        ) : bad ? (
          message
        ) : rows.length ? (
          rows.map(([k, v]) => (
            <div className="r" key={k}>
              <span>{k}</span>
              <b>{v}</b>
            </div>
          ))
        ) : (
          <span className="muted">{p.idleHint}</span>
        )}
      </div>
      <button type="submit" className="wide primary" disabled={!ready}>
        {p.busy ? "Ждём подтверждения…" : p.submitLabel}
      </button>
    </form>
  );
}
