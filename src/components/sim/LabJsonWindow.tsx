/* SA Labs — просмотр/редактирование JSON-конфигурации лаборатории:
   загрузка из Dexie (или текущей лабы), валидация, применение, скачивание. */
"use client";
import React, { useEffect, useRef, useState } from "react";
import { useSim } from "@/lib/store";
import { getLab } from "@/lib/db";
import type { LabDoc } from "@/lib/sim/core";

export default function LabJsonWindow() {
  const win = useSim((s) => s.labJsonWin);
  const closeLabJson = useSim((s) => s.closeLabJson);
  const lab = useSim((s) => s.lab);
  const labsList = useSim((s) => s.labsList);
  const focusWin = useSim((s) => s.focusWin);
  const zWin = useSim((s) => s.winZ["labjson"]);
  const zTop = useSim((s) => s.winZTop);
  const toast = useSim((s) => s.toast);
  const [text, setText] = useState("");
  const [srcLabel, setSrcLabel] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const taRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!win) return;
    setErr(null);
    setDirty(false);
    (async () => {
      try {
        if (win.labId) {
          const rec = await getLab(win.labId);
          if (rec?.doc) {
            setText(JSON.stringify(rec.doc, null, 2));
            setSrcLabel(`сохранённая: ${rec.title || win.labId}`);
            return;
          }
        }
        if (lab) {
          setText(JSON.stringify(lab, null, 2));
          setSrcLabel(`текущая: ${lab.meta?.title || "без названия"} (несохранённые изменения включены)`);
          return;
        }
        setText("// нет открытой лаборатории — вставьте JSON и нажмите «Проверить и применить»");
        setSrcLabel("вставка из буфера");
      } catch (e) {
        setErr((e as Error).message);
      }
    })();
  }, [win?.open, win?.labId, lab?.meta?.id, lab]);

  if (!win) return null;

  const validate = (jsonText: string): LabDoc | null => {
    const doc = JSON.parse(jsonText) as LabDoc;
    if (!doc || typeof doc !== "object") throw new Error("JSON не является объектом");
    if (!Array.isArray(doc.nodes) || !doc.nodes.length) throw new Error("в конфиге нет узлов (nodes)");
    for (const n of doc.nodes) {
      if (!n.id || !n.type || !n.position) throw new Error(`узел ${n.id || "?"}: обязательны id, type, position`);
    }
    if (doc.links) {
      for (const l of doc.links) {
        if (!l.from || !l.to) throw new Error(`соединение ${l.id || "?"}: обязательны from и to`);
      }
    }
    return doc;
  };

  const apply = () => {
    try {
      const doc = validate(text);
      if (!doc) return;
      if (!doc.meta?.id || doc.meta.id.startsWith("lab-")) {
        const st = useSim.getState();
        st.loadLabDoc(doc, doc.meta?.id);
      } else {
        const st = useSim.getState();
        st.loadLabDoc(doc, doc.meta.id);
      }
      toast("JSON применён — лаборатория загружена", "success");
      setDirty(false);
      setErr(null);
      closeLabJson();
    } catch (e) {
      setErr(`Ошибка JSON: ${(e as Error).message}`);
    }
  };

  const download = () => {
    try {
      const doc = JSON.parse(text);
      const title = (doc.meta?.title || "lab").replace(/[^\wа-яёА-ЯЁ -]/gi, "").slice(0, 40) || "lab";
      const blob = new Blob([text], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${title}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) {
      setErr(`Не удалось скачать: ${(e as Error).message}`);
    }
  };

  return (
    <div className={`labjson ${zWin != null && zWin === zTop ? "ontop" : ""}`} style={{ zIndex: zWin ?? 415 }}
      onPointerDownCapture={() => focusWin("labjson")}>
      <div className="labjson-head">
        <b>Конфигурация лаборатории (JSON)</b>
        <span className="dim small">{srcLabel}</span>
        <span className="tb-spacer" />
        {labsList.length > 0 && (
          <select className="labjson-select" value={win.labId || ""} onChange={(e) => { if (e.target.value) useSim.getState().openLabJson(e.target.value); else useSim.getState().openLabJson(); }}>
            <option value="">— выбрать сохранённую —</option>
            {labsList.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
          </select>
        )}
        <button className="dw-btn" onClick={closeLabJson} title="Закрыть">×</button>
      </div>
      <div className="labjson-toolbar">
        <button className="btn tiny primary" onClick={apply}>Проверить и применить</button>
        <button className="btn tiny ghost" onClick={() => { try { const d = validate(text); setText(JSON.stringify(d, null, 2)); setErr(null); toast("JSON валиден", "success"); } catch (e) { setErr(`Ошибка JSON: ${(e as Error).message}`); } }}>
          Проверить
        </button>
        <button className="btn tiny ghost" onClick={download}>Скачать .json</button>
        <button className="btn tiny ghost" onClick={() => { navigator.clipboard?.writeText(text).then(() => toast("JSON скопирован в буфер обмена", "success")).catch(() => toast("Буфер обмена недоступен", "error")); }}>
          Копировать
        </button>
        {dirty && <span className="labjson-dirty">изменён</span>}
      </div>
      {err && <div className="labjson-err">{err}</div>}
      <textarea
        ref={taRef}
        className="labjson-text"
        value={text}
        spellCheck={false}
        onChange={(e) => { setText(e.target.value); setDirty(true); setErr(null); }}
      />
    </div>
  );
}
