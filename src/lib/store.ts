/* SA Labs — состояние приложения (zustand) + подключение DES-воркера */
"use client";
import { create } from "zustand";
import {
  AnimPkt, CaptureRecord, LabDoc, LogRecord, TopoLinkView, TopoNodeView, deepClone, NodeType,
} from "./sim/core";
import type { NodeTables, UiToWorker, WorkerToUi } from "./protocol";
import { terminalBus } from "./terminal-bus";
import { ensureDemoLabs, getLab, listLabs, saveLab, uid } from "./db";

export interface MissionResult {
  id: string; title: string; allPass: boolean;
  checks: { desc: string; pass: boolean; detail: string }[];
}

export type Toast = { id: number; text: string; kind: "info" | "error" | "success" | "warning" };

export interface ExamState {
  active: boolean;
  startedAt: number;      // real ms
  minutes: number;
  finished: boolean;
}

interface SimState {
  booted: boolean;
  nodes: TopoNodeView[];
  links: TopoLinkView[];
  clock: number;
  paused: boolean;
  speed: number;
  lastClockTs: number;

  lab: LabDoc | null;
  labSourceId: string | null;
  labDirty: boolean;
  labsList: { id: string; title: string; updatedAt: number; isDemo?: boolean }[];

  selectedNodeId: string | null;
  selectedLinkId: string | null;

  terminals: string[];
  captures: CaptureRecord[];
  logs: LogRecord[];
  anims: AnimPkt[];

  rightTab: "inspector" | "missions";
  tablesTab: number; // какой под-раздел таблиц
  tables: NodeTables | null;
  missionResults: MissionResult[] | null;
  missionsRunning: boolean;
  hintsShown: Record<string, number>;

  linkMode: boolean;
  linkFrom: string | null;
  toasts: Toast[];

  paletteOpen: boolean;
  exam: ExamState | null;

  // actions
  boot(labId?: string): Promise<void>;
  loadLab(id: string): Promise<void>;
  loadLabDoc(doc: LabDoc, sourceId?: string): void;
  saveCurrent(): Promise<void>;
  refreshLabs(): Promise<void>;
  newBlankLab(): void;
  resetLab(): void;
  setLabTitle(t: string): void;

  selectNode(id: string | null): void;
  selectLink(id: string | null): void;
  openTerminal(id: string): void;
  closeTerminal(id: string): void;

  addNode(type: NodeType): void;
  removeSelected(): void;
  startLink(): void;
  canvasClickNode(id: string): void;
  setSpeed(s: number): void;
  togglePause(): void;
  step(): void;

  setRightTab(tab: "inspector" | "missions"): void;
  runMissions(): void;
  showHint(missionId: string): void;

  setPalette(open: boolean): void;
  startExam(): void;
  stopExam(finish?: boolean): void;
  injectFaults(count?: number): void;

  toast(text: string, kind?: Toast["kind"]): void;
  estClock(): number;
}

let sim: { post: (m: UiToWorker) => void } | null = null;
let reqSeq = 1;
const nextReq = () => reqSeq++;

function makeSimClient(onMsg: (m: WorkerToUi) => void): { post: (m: UiToWorker) => void } {
  try {
    const worker = new Worker(new URL("../workers/des.worker.ts", import.meta.url));
    worker.onmessage = (e: MessageEvent<WorkerToUi>) => onMsg(e.data);
    return { post: (m) => worker.postMessage(m) };
  } catch (err) {
    // резервный режим: движок на main thread (если Worker недоступен)
    const pending: UiToWorker[] = [];
    let host: { handle(m: UiToWorker): void } | null = null;
    import("./sim/worker-core").then((mod) => {
      host = mod.createEngineHost(onMsg as any);
      for (const m of pending) host.handle(m);
      pending.length = 0;
    });
    return {
      post: (m) => {
        if (host) host.handle(m);
        else pending.push(m);
      },
    };
  }
}

let toastSeq = 1;

export const useSim = create<SimState>((set, get) => {
  const onMsg = (m: WorkerToUi) => {
    switch (m.t) {
      case "boot":
      case "topo": {
        set({ nodes: m.nodes, links: m.links, clock: m.clock, lastClockTs: performance.now(), booted: true });
        break;
      }
      case "out": {
        if (m.nl) terminalBus.emit(m.nodeId, m.text.endsWith("\n") ? m.text : m.text + "\n", false);
        else terminalBus.emit(m.nodeId, m.text, false);
        break;
      }
      case "clear": {
        terminalBus.emitClear(m.nodeId);
        break;
      }
      case "clock": {
        set({ clock: m.clock, paused: m.paused, speed: m.speed, lastClockTs: performance.now() });
        break;
      }
      case "anim": {
        const now = get().estClock();
        const alive = get().anims.filter((a) => a.t0 + a.dur > now - 2000);
        set({ anims: [...alive, ...m.anims].slice(-120) });
        break;
      }
      case "capture": {
        if (m.records.length === 0) { set({ captures: [] }); break; }
        const merged = [...get().captures, ...m.records];
        set({ captures: merged.slice(-400) });
        break;
      }
      case "logs": {
        if (m.records.length === 0) { set({ logs: [] }); break; }
        set({ logs: [...get().logs, ...m.records].slice(-200) });
        break;
      }
      case "linkResult": {
        if (!m.ok) get().toast(m.reason || "Не удалось создать соединение", "error");
        break;
      }
      case "tables": {
        dispatchTables(m.reqId, m.tables);
        set({ tables: m.tables });
        break;
      }
      case "completeResult": {
        dispatchPending(m.reqId, "complete", { completed: m.completed, lines: m.lines });
        break;
      }
      case "helpResult": {
        dispatchPending(m.reqId, "help", m.lines);
        break;
      }
      case "missionsResult": {
        set({ missionResults: m.missions, missionsRunning: false });
        if (m.missions.length && m.missions.every((x) => x.allPass)) {
          get().toast("Все миссии выполнены!", "success");
          if (get().exam?.active && !get().exam?.finished) get().stopExam(true);
        }
        break;
      }
      case "faultsResult": {
        if (m.applied.length) get().toast(`Внесено неисправностей: ${m.applied.length} — найдите и устраните`, "warning");
        else get().toast("Подходящих узлов для неисправностей нет", "info");
        break;
      }
      case "exportResult": {
        const doc = m.doc;
        if (doc) {
          const st = get();
          const withMeta: LabDoc = { ...doc, meta: { ...doc.meta, title: st.lab?.meta.title || doc.meta.title } };
          set({ lab: withMeta });
          if (st.labSourceId) {
            saveLab(withMeta, withMeta.meta.id.startsWith("lab-")).then(() => st.refreshLabs());
          }
        }
        break;
      }
    }
  };

  return {
    booted: false,
    nodes: [],
    links: [],
    clock: 0,
    paused: false,
    speed: 5,
    lastClockTs: 0,

    lab: null,
    labSourceId: null,
    labDirty: false,
    labsList: [],

    selectedNodeId: null,
    selectedLinkId: null,

    terminals: [],
    captures: [],
    logs: [],
    anims: [],

    rightTab: "inspector",
    tablesTab: 0,
    tables: null,
    missionResults: null,
    missionsRunning: false,
    hintsShown: {},

    linkMode: false,
    linkFrom: null,
    toasts: [],

    paletteOpen: false,
    exam: null,

    async boot(labId) {
      if (sim) return;
      await ensureDemoLabs();
      await get().refreshLabs();
      sim = makeSimClient(onMsg);
      const target = labId || localStorage.getItem("salabs-lastlab") || "lab-home-basics";
      await get().loadLab(target);
    },

    async loadLab(id) {
      const rec = await getLab(id);
      if (rec) {
        get().loadLabDoc(deepClone(rec.doc), id);
        localStorage.setItem("salabs-lastlab", id);
      } else {
        const first = (await listLabs())[0];
        if (first) { get().loadLabDoc(deepClone(first.doc), first.id); localStorage.setItem("salabs-lastlab", first.id); }
      }
    },

    loadLabDoc(doc, sourceId) {
      set({
        lab: deepClone(doc), labSourceId: sourceId ?? null, labDirty: false,
        nodes: [], links: [], captures: [], logs: [], anims: [], missionResults: null,
        selectedNodeId: null, selectedLinkId: null, terminals: [], linkMode: false, linkFrom: null,
        clock: 0, paused: false, tables: null,
      });
      sim?.post({ t: "init", lab: doc });
      get().refreshLabs();
    },

    async refreshLabs() {
      const labs = await listLabs();
      set({ labsList: labs.map((l) => ({ id: l.id, title: l.title, updatedAt: l.updatedAt, isDemo: l.isDemo })) });
    },

    async saveCurrent() {
      const st = get();
      if (!st.lab) return;
      sim?.post({ t: "export", reqId: nextReq() });
      st.toast("Сохранение…", "info");
    },

    newBlankLab() {
      const id = uid("lab");
      const doc: LabDoc = {
        version: "1.0",
        meta: { id, title: "Новая лаборатория", author: "student", difficulty: "beginner", tags: [] },
        simulation: { seed: Math.floor(Math.random() * 100000) },
        nodes: [],
        links: [],
        missions: [],
      };
      get().loadLabDoc(doc, id);
      saveLab(doc).then(() => get().refreshLabs());
      localStorage.setItem("salabs-lastlab", id);
    },

    resetLab() {
      sim?.post({ t: "reset" });
      const st = get();
      if (st.labSourceId) {
        getLab(st.labSourceId).then((rec) => {
          if (rec) set({ lab: deepClone(rec.doc) });
        });
      }
      set({ captures: [], logs: [], anims: [], missionResults: null, selectedNodeId: null, terminals: [] });
      get().toast("Состояние лаборатории сброшено к исходному", "info");
    },

    setLabTitle(t) {
      const st = get();
      if (!st.lab) return;
      set({ lab: { ...st.lab, meta: { ...st.lab.meta, title: t } }, labDirty: true });
    },

    selectNode(id) {
      set({ selectedNodeId: id, selectedLinkId: null });
    },
    selectLink(id) {
      set({ selectedLinkId: id, selectedNodeId: null });
    },

    openTerminal(id) {
      set((s) => ({ terminals: s.terminals.includes(id) ? s.terminals : [...s.terminals, id], selectedNodeId: id }));
    },
    closeTerminal(id) {
      set((s) => ({ terminals: s.terminals.filter((t) => t !== id) }));
    },

    addNode(type) {
      const st = get();
      const names: Record<NodeType, string> = {
        pc: "PC", server: "SRV", "switch-l2": "SW", router: "R",
      };
      const count = st.nodes.filter((n) => n.type === type).length + 1;
      const id = uid(type.split("-")[0]);
      const label = `${names[type]}-${count}`;
      const x = 260 + Math.round(Math.random() * 260);
      const y = 200 + Math.round(Math.random() * 180);
      sim?.post({ t: "addNode", id, type, label, x, y });
      set({ labDirty: true });
      get().toast(`Добавлено устройство ${label}`, "info");
    },

    removeSelected() {
      const st = get();
      if (st.selectedLinkId) {
        sim?.post({ t: "removeLink", linkId: st.selectedLinkId });
        set({ selectedLinkId: null, labDirty: true });
        get().toast("Кабель удалён", "info");
      } else if (st.selectedNodeId) {
        const id = st.selectedNodeId;
        sim?.post({ t: "removeNode", id });
        set({
          selectedNodeId: null,
          terminals: st.terminals.filter((t) => t !== id),
          labDirty: true,
        });
        get().toast("Устройство удалено", "info");
      }
    },

    startLink() {
      set((s) => ({ linkMode: !s.linkMode, linkFrom: null }));
    },

    canvasClickNode(id) {
      const st = get();
      if (st.linkMode) {
        if (!st.linkFrom) {
          set({ linkFrom: id });
          get().toast("Выберите второе устройство для соединения", "info");
        } else if (st.linkFrom === id) {
          set({ linkFrom: null });
        } else {
          const from = st.linkFrom;
          // авто-выбор первых свободных портов на обоих устройствах (валидация)
          const nodeA = st.nodes.find((n) => n.id === from);
          const nodeB = st.nodes.find((n) => n.id === id);
          const freeA = nodeA?.ports.find((p) => !p.connected);
          const freeB = nodeB?.ports.find((p) => !p.connected);
          if (!freeA || !freeB) {
            get().toast(`Нет свободных портов на ${!freeA ? nodeA?.hostname || from : nodeB?.hostname || id}`, "error");
            set({ linkFrom: null, linkMode: false });
            return;
          }
          sim?.post({ t: "addLink", fromNode: from, fromPort: freeA.name, toNode: id, toPort: freeB.name, reqId: nextReq() });
          set({ linkFrom: null, linkMode: false, labDirty: true });
          get().toast("Кабель подключён", "success");
        }
      } else {
        set({ selectedNodeId: id, selectedLinkId: null });
      }
    },

    setSpeed(s) {
      sim?.post({ t: "speed", speed: s });
    },
    togglePause() {
      sim?.post({ t: "pause", paused: !get().paused });
    },
    step() {
      sim?.post({ t: "step", ms: 200 });
    },

    setRightTab(tab) {
      set({ rightTab: tab });
    },

    setPalette(open) {
      set({ paletteOpen: open });
    },

    startExam() {
      const lab = get().lab;
      if (!lab) return;
      const minutes = lab.meta.examMinutes || 10;
      set({ exam: { active: true, startedAt: Date.now(), minutes, finished: false }, hintsShown: {}, missionResults: null });
      get().toast(`Экзамен начат: ${minutes} мин, подсказки скрыты`, "warning");
    },

    stopExam(finish = false) {
      const exam = get().exam;
      if (!exam) return;
      set({ exam: { ...exam, active: false, finished: true } });
      if (finish) {
        get().toast("Время вышло — автопроверка миссий", "info");
        get().runMissions();
      } else {
        get().toast("Экзамен завершён вручную", "info");
      }
    },

    injectFaults(count = 1) {
      sim?.post({ t: "faults", count, reqId: nextReq() });
    },

    runMissions() {
      set({ missionsRunning: true });
      sim?.post({ t: "missions", reqId: nextReq() });
    },

    showHint(missionId) {
      set((s) => ({ hintsShown: { ...s.hintsShown, [missionId]: (s.hintsShown[missionId] || 0) + 1 } }));
    },

    toast(text, kind = "info") {
      const id = toastSeq++;
      set((s) => ({ toasts: [...s.toasts, { id, text, kind }].slice(-4) }));
      setTimeout(() => {
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
      }, 3200);
    },

    estClock() {
      const st = get();
      if (st.paused) return st.clock;
      return st.clock + (performance.now() - st.lastClockTs) * st.speed;
    },
  };
});

/** отправка CLI-команды и служебных запросов */
export function sendCli(nodeId: string, line: string): void {
  sim?.post({ t: "cli", nodeId, line });
}
export function sendCliKey(nodeId: string, key: "ctrlc"): void {
  sim?.post({ t: "cliKey", nodeId, key });
}
export function requestComplete(nodeId: string, line: string, cb: (r: { completed?: string; lines?: string[] }) => void): void {
  const req = nextReq();
  pendingComplete.set(req, cb);
  sim?.post({ t: "complete", nodeId, line, reqId: req });
}
export function requestHelp(nodeId: string, line: string, cb: (lines: string[]) => void): void {
  const req = nextReq();
  pendingHelp.set(req, cb);
  sim?.post({ t: "help", nodeId, line, reqId: req });
}
const pendingComplete = new Map<number, (r: { completed?: string; lines?: string[] }) => void>();
const pendingHelp = new Map<number, (lines: string[]) => void>();

export function dispatchPending(reqId: number, kind: "complete" | "help", payload: any): void {
  if (kind === "complete") {
    const cb = pendingComplete.get(reqId);
    if (cb) { cb(payload); pendingComplete.delete(reqId); }
  } else {
    const cb = pendingHelp.get(reqId);
    if (cb) { cb(payload); pendingHelp.delete(reqId); }
  }
}

export function requestTables(nodeId: string, cb: (t: NodeTables | null) => void): void {
  const req = nextReq();
  pendingTables.set(req, cb);
  sim?.post({ t: "nodeTables", nodeId, reqId: req });
}
const pendingTables = new Map<number, (t: NodeTables | null) => void>();

export function dispatchTables(reqId: number, tables: NodeTables | null): void {
  const cb = pendingTables.get(reqId);
  if (cb) { cb(tables); pendingTables.delete(reqId); }
}

export function sendRaw(msg: UiToWorker): void {
  sim?.post(msg);
}
