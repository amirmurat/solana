// Уведомления в правом нижнем углу: «ждём подпись/подтверждение» → «готово + Explorer» или ошибка.
// Успех исчезает сам через 30 с, ошибка висит, пока не закроют.
import { useEffect } from "react";

export interface Toast {
  id: number;
  kind: "pending" | "ok" | "error";
  title: string;
  detail?: string;
  sig?: string;
}

interface Props {
  toasts: Toast[];
  dismiss: (id: number) => void;
  explorer: (kind: "tx" | "address", id: string) => string;
}

function Item({ t, dismiss, explorer }: { t: Toast; dismiss: (id: number) => void; explorer: Props["explorer"] }) {
  useEffect(() => {
    if (t.kind !== "ok") return;
    const timer = setTimeout(() => dismiss(t.id), 30_000); // на демо залу нужно время прочитать
    return () => clearTimeout(timer);
  }, [t.kind, t.id, dismiss]);
  return (
    <div className={`toast ${t.kind}`} role={t.kind === "error" ? "alert" : "status"}>
      {t.kind === "pending" ? <div className="spinner" aria-hidden /> : <div className="mark" aria-hidden>{t.kind === "ok" ? "✓" : "!"}</div>}
      <div>
        <div className="t">{t.title}</div>
        {t.detail && <div className="d">{t.detail}</div>}
        {t.sig && (
          <div className="d">
            <a href={explorer("tx", t.sig)} target="_blank" rel="noreferrer">
              Открыть транзакцию в Explorer ↗
            </a>
          </div>
        )}
      </div>
      {t.kind !== "pending" && (
        <button className="link" onClick={() => dismiss(t.id)}>
          Скрыть
        </button>
      )}
    </div>
  );
}

export function Toasts({ toasts, dismiss, explorer }: Props) {
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <Item key={t.id} t={t} dismiss={dismiss} explorer={explorer} />
      ))}
    </div>
  );
}
