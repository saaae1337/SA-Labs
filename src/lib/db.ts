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

const SEED_KEY = "salabs-seed-v1";

export async function ensureDemoLabs(): Promise<void> {
  const seeded = localStorage.getItem(SEED_KEY);
  if (seeded === "1") return;
  for (const doc of DEMO_LABS) {
    await db.labs.put({ id: doc.meta.id, title: doc.meta.title, doc: deepClone(doc), updatedAt: Date.now(), isDemo: true });
  }
  localStorage.setItem(SEED_KEY, "1");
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
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
}
