/* SA Labs — локальное хранилище лабораторий (IndexedDB через Dexie) */
import Dexie, { type Table } from "dexie";
import { LabDoc, deepClone } from "./sim/core";
import { DEMO_LABS } from "./sim/labs";

export interface LabRecord {
  id: string;
  title: string;
  doc: LabDoc;
  updatedAt: number;
  isDemo?: boolean;
}

class SaLabsDb extends Dexie {
  labs!: Table<LabRecord, string>;
  constructor() {
    super("sa-labs");
    this.version(1).stores({ labs: "id, title, updatedAt, isDemo" });
  }
}

export const db = new SaLabsDb();

export async function ensureDemoLabs(): Promise<void> {
  // по-лабораторная синхронизация: новые демо-лаборатории и обновлённые версии
  // попадают в хранилище, пользовательские лаборатории не затрагиваются
  const existing = new Map((await db.labs.toArray()).map((l) => [l.id, l]));
  let changed = false;
  for (const doc of DEMO_LABS) {
    const rec = existing.get(doc.meta.id);
    if (!rec || (rec.isDemo && rec.doc?.version !== doc.version)) {
      await db.labs.put({ id: doc.meta.id, title: doc.meta.title, doc: deepClone(doc), updatedAt: rec?.updatedAt ?? Date.now(), isDemo: true });
      changed = true;
    }
  }
  // migrate старый ключ сидов
  if (changed) localStorage.setItem("salabs-seed-v4", "1");
}

export async function listLabs(): Promise<LabRecord[]> {
  const all = await db.labs.toArray();
  return all.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function saveLab(doc: LabDoc, isDemo = false): Promise<void> {
  await db.labs.put({ id: doc.meta.id, title: doc.meta.title || "Без названия", doc: deepClone(doc), updatedAt: Date.now(), isDemo });
}

export async function getLab(id: string): Promise<LabRecord | undefined> {
  return db.labs.get(id);
}

export async function deleteLab(id: string): Promise<void> {
  await db.labs.delete(id);
}

export function uid(prefix = "n"): string {
  // crypto.randomUUID где доступен — без коллизий; фолбэк для старых сред
  try {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
      return `${prefix}-${crypto.randomUUID().slice(0, 12)}`;
    }
  } catch {}
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
}
