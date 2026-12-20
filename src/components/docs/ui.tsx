"use client";

/* Переиспользуемые блоки документации SA Labs:
   Code — терминальный блок с копированием, Note — callout, K — kbd,
   Fold — сворачиваемый подраздел (второй уровень раскрытия),
   T — карточка-таблица, DocSection — сворачиваемый раздел (первый уровень). */

import { useState, type ReactNode } from "react";

/* ---------- kbd ---------- */
export const K = ({ children }: { children: ReactNode }) => <span className="kbd">{children}</span>;

/* ---------- терминальный блок кода с кнопкой копирования ---------- */
export function Code({ title, children }: { title?: string; children: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(children);
      ok = true;
    } catch {
      /* фолбэк для контекстов без Clipboard API */
      try {
        const ta = document.createElement("textarea");
        ta.value = children;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        ta.remove();
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };
  return (
    <div className="sa-doc-code">
      <div className="sa-doc-code-head">
        <span className="sa-doc-code-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="sa-doc-code-title">{title ?? "terminal"}</span>
        <button type="button" className="sa-doc-code-copy" onClick={copy}>
          <span className="material-symbols-rounded">{copied ? "check" : "content_copy"}</span>
          {copied ? "Скопировано" : "Копировать"}
        </button>
      </div>
      <pre>{children}</pre>
    </div>
  );
}

/* ---------- callout-подсказка ---------- */
export function Note({
  kind = "tip",
  title,
  children,
}: {
  kind?: "tip" | "ok" | "warn" | "info";
  title: string;
  children: ReactNode;
}) {
  const icon = kind === "ok" ? "check_circle" : kind === "warn" ? "warning" : kind === "info" ? "info" : "lightbulb";
  return (
    <div className={`sa-doc-note kind-${kind}`}>
      <span className="sa-doc-note-ico material-symbols-rounded" aria-hidden="true">
        {icon}
      </span>
      <p>
        <b>{title}</b> {children}
      </p>
    </div>
  );
}

/* ---------- сворачиваемый подраздел (второй уровень) ---------- */
export function Fold({
  title,
  children,
  open = false,
}: {
  title: string;
  children: ReactNode;
  open?: boolean;
}) {
  return (
    <details className="sa-doc-fold" open={open}>
      <summary>
        <span className="chev material-symbols-rounded" aria-hidden="true">
          chevron_right
        </span>
        <span className="t">{title}</span>
      </summary>
      <div className="sa-doc-fold-body">{children}</div>
    </details>
  );
}

/* ---------- карточка-таблица ---------- */
export function T({ head, rows }: { head: ReactNode[]; rows: ReactNode[][] }) {
  return (
    <div className="sa-doc-table">
      <table>
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={j === 0 ? "first" : undefined}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------- сворачиваемый раздел (первый уровень) ----------
   Управляемый details: состояние живёт в DocsPage (персист и «всё/ничего»). */
export function DocSection({
  id,
  no,
  title,
  hint,
  open,
  onToggle,
  children,
}: {
  id: string;
  no: string;
  title: string;
  hint?: string;
  open: boolean;
  onToggle: (id: string, open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <details
      className={`sa-doc-sec${open ? " open" : ""}`}
      id={id}
      open={open}
      onToggle={(e) => onToggle(id, (e.currentTarget as HTMLDetailsElement).open)}
    >
      <summary className="sa-doc-sec-head">
        <span className="no">{no}</span>
        <span className="t">{title}</span>
        {hint && <span className="hint">{hint}</span>}
        <span className="chev material-symbols-rounded" aria-hidden="true">
          expand_more
        </span>
      </summary>
      <div className="sa-doc-sec-body">{children}</div>
    </details>
  );
}
