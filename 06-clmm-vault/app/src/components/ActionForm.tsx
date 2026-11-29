import { useId, useState } from "react";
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
  /** Если задано — действие сейчас невозможно (контракт), текст объясняет почему. */
  blockedReason?: string;
  busy: boolean;
  submitLabel: string;
  idleHint: string; // что показать, пока ничего не введено
  onSubmit: (amount: bigint) => Promise<boolean>;
}

/**
 * Ошибки показываем после выхода из поля или по нажатию кнопки — не во время набора.
 * Разбивка (комиссия → в vault → shares) обновляется сразу: это подсказка, а не ошибка.
 * Кнопка не выключается из-за неполного ввода: нажатие покажет, что не так.
 */
export function ActionForm(p: Props) {
  const id = useId();
  const [text, setText] = useState("");
  const [touched, setTouched] = useState(false);

  let amount: bigint | null = null;
  let error = "";
  let rows: [string, string][] = [];
  if (!text.trim()) error = "Введите сумму";
  else {
    try {
      amount = parseAmount(text, p.decimals);
      if (amount === 0n) error = "Сумма должна быть больше нуля";
      else if (amount > p.max) error = `Доступно только ${formatAmount(p.max, p.decimals)} ${p.unit}`;
      else {
        const pv = p.preview(amount); // контракт откажет — не отправляем подпись зря
        if (pv.ok) rows = pv.rows;
        else error = pv.error;
      }
    } catch (e: any) {
      error = e.message;
    }
  }
  const showError = touched && !!error && !p.blockedReason;
  const blocked = !!p.blockedReason || p.busy;

  return (
    <form
      className="action"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        if (blocked) return;
        if (error || amount === null) return setTouched(true);
        if (await p.onSubmit(amount)) {
          setText("");
          setTouched(false);
        }
      }}
    >
      <div className="field-label">
        <label htmlFor={id}>{p.label}</label>
        <button type="button" className="link" disabled={blocked || p.max === 0n} onClick={() => (setText(formatAmount(p.max, p.decimals)), setTouched(false))}>
          Вставить всё: {shortAmount(p.max, p.decimals)} {p.unit}
        </button>
      </div>
      <div className="row">
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          value={text}
          onChange={(e) => (setText(e.target.value), setTouched(false))}
          onBlur={() => text.trim() && setTouched(true)}
          disabled={blocked}
          aria-invalid={showError}
          aria-describedby={`${id}-help`}
        />
        <span className="unit-tag">{p.unit}</span>
      </div>
      <div id={`${id}-help`} className={`breakdown ${p.blockedReason || showError ? "bad" : rows.length ? "" : "info"}`} aria-live="polite">
        {p.blockedReason ??
          (showError ? error : rows.length ? rows.map(([k, v]) => (
            <div className="r" key={k}>
              <span>{k}</span>
              <b>{v}</b>
            </div>
          )) : p.idleHint)}
      </div>
      <button type="submit" className="wide" disabled={blocked}>
        {p.busy ? "Ждём подтверждения…" : p.submitLabel}
      </button>
    </form>
  );
}
