/* SA Labs — состояние приложения (zustand) + подключение DES-воркера */
"use client";
import { create } from "zustand";
import {
  AnimPkt, CaptureRecord, LabDoc, LogRecord, NodeFx, SiteCfg, SiteKind, SITE_KINDS, TopoLinkView, TopoNodeView, deepClone, NodeType, GuestCfg,
} from "./sim/core";
import type { NodeTables, UiToWorker, WorkerToUi, GuestPatch } from "./protocol";
import { terminalBus } from "./terminal-bus";
import { ensureDemoLabs, getLab, listLabs, saveLab, uid } from "./db";
import { suggestWinPos, clampWinRect, safeWidth, settleWindows, toastZone, type WinBox } from "./sim/winlayout";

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

export type CanvasMode = "logic" | "phys" | "geo" | "xray" | "routes" | "traffic";

/** загрузка линка за скользящее окно 5 виртуальных секунд (считает движок) */
export interface LinkStat { fps: number; mbps: number; util: number }

export interface PathHop { node: string; hostname: string; type: string; iface?: string; via?: string; detail?: string[] }

/* режим «ping отсюда»: источник выбран, ждём ЛКМ по цели на канвасе */
export interface PingModeState { fromId: string }

/* результат быстрого ping-инструмента (ПКМ → «Ping отсюда» → ЛКМ по цели) */
export interface PingToolResult {
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  dst: string;              // IP цели
  running: boolean;
  sent?: number;
  received?: number;
  lastRttMs?: number;       // RTT последнего ответа (живой прогресс)
  finishedAt?: number;      // performance.now() завершения — для подсветки пути после конца
}

export interface JournalEntry {
  n: number;
  at: number;          // реальное время, мс
  node: string;
  line: string;
}

export interface Snapshot {
  id: string;
  at: number;          // реальное время, мс
  label: string;
  doc: LabDoc;
  journalCount: number;
}

export interface Settings {
  termFont: number;    // px терминала
  grid: boolean;       // точечная решётка канваса
  anims: boolean;      // анимация пакетов
}

/* плавающее окно устройства (двойной клик) */
export interface DeviceWindow {
  nodeId: string;
  x: number; y: number; w: number; h: number;
  tab: string;
  maximized: boolean;
}

/* плавающее окно терминала (xterm) */
export interface TermGeom {
  x: number; y: number; w: number; h: number;
  min: boolean;
  max: boolean;
}

/* контекстное меню правой кнопки */
export interface ContextMenuState {
  x: number; y: number;
  kind: "node" | "link" | "canvas" | "site";
  id?: string;          // nodeId или linkId
  linkId?: string;
}

/* выбор порта при прокладке кабеля */
export interface PortPick {
  nodeId: string;
  screenX: number; screenY: number;
}

interface SimState {
  booted: boolean;
  nodes: TopoNodeView[];
  links: TopoLinkView[];
  sites: SiteCfg[];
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
  nodeFx: NodeFx[];
  linkStats: Record<string, LinkStat>;   // утилизация линков за окно 5 с (движок)

  rightTab: "inspector" | "missions" | "journal" | "diag";
  tablesTab: number; // какой под-раздел таблиц
  tables: NodeTables | null;
  missionResults: MissionResult[] | null;
  missionsRunning: boolean;
  hintsShown: Record<string, number>;

  canvasMode: CanvasMode;
  pathFrom: string | null;
  pathDst: string;
  pathResult: { hops: PathHop[]; complete: boolean; reason?: string } | null;
  pathAt: number | null;            // виртуальное время завершения трассы (разовое проигрывание)
  pathRunning: boolean;
  traceReportOpen: boolean;         // плавающее окно «Отчёт трассировки»

  pingMode: PingModeState | null;   // «ping отсюда» — выбор цели кликом
  pingResult: PingToolResult | null;

  journal: JournalEntry[];
  snapshots: Snapshot[];
  settings: Settings;
  pendingSnapshot: boolean;
  pendingExport: "download" | "snapshot" | null;

  linkMode: boolean;
  linkFrom: string | null;          // nodeId первого устройства
  linkFromPort: string | null;      // выбранный порт первого устройства
  cableId: string;                  // выбранный тип кабеля
  portPick: PortPick | null;        // открыто окно выбора порта
  toasts: Toast[];

  contextMenu: ContextMenuState | null;
  deviceWindows: DeviceWindow[];

  /* глобальный менеджер слоёв плавающих окон: ключ → z-index.
     Ключи: "dw:<nodeId>" (окно устройства), "term:<nodeId>" (терминал),
     "web" (браузер оператора), "trace" (отчёт трассировки).
     Активное окно (последний клик) всегда получает верхний слой. */
  winZ: Record<string, number>;
  winZTop: number;

  sidebarRail: boolean;             // левая панель в режиме рельсы (иконки)
  rightCollapsed: boolean;          // правая панель скрыта
  termGeom: Record<string, TermGeom>;   // геометрия плавающих терминалов

  /* окно веб-интерфейса (браузер оператора) */
  webWin: { targetId: string; url: string; x: number; y: number; w: number; h: number } | null;
  rdpWin: { open: boolean; addr: string; connectedTo?: string } | null;
  labJsonWin: { open: boolean; labId?: string } | null;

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

  addNode(type: NodeType, osPreset?: string): void;
  removeSelected(): void;
  startLink(fromNodeId?: string): void;
  hwUpgrade(nodeId: string, patch: { cpuId?: string; gpuId?: string; ramKitId?: string; diskKitId?: string }): void;
  setLinkCable(id: string): void;
  relengthLink(linkId: string): void;
  linkPortPick(nodeId: string, screenX: number, screenY: number): void;
  closePortPick(): void;
  pickPort(port: string): void;
  canvasClickNode(id: string): void;
  canvasClickLink(id: string): void;
  setSpeed(s: number): void;
  togglePause(): void;
  step(): void;

  /* правый клик */
  openContextMenu(x: number, y: number, kind: "node" | "link" | "canvas" | "site", id?: string): void;
  closeContextMenu(): void;
  renameNode(id: string, hostname: string): void;
  togglePower(id: string): void;
  installOs(nodeId: string, distro: string): void;

  /* площадки (физическая география) */
  commitSites(sites: SiteCfg[]): void;
  siteAdd(kind: SiteKind): void;
  siteUpdate(id: string, patch: Partial<Pick<SiteCfg, "name" | "kind" | "parent" | "address">>): void;
  siteMove(id: string, x: number, y: number, moveMembers?: boolean): void;
  siteDelete(id: string): void;
  siteAutoLayout(): void;
  assignNodeSite(nodeId: string, siteId: string | null): void;

  /* гости Proxmox */
  guestCreate(parentId: string, g: GuestCfg): void;
  guestRemove(parentId: string, vmid: number): void;
  guestState(parentId: string, vmid: number, state: "stopped" | "running"): void;
  guestSnapshot(parentId: string, vmid: number, name: string): void;
  guestRollback(parentId: string, vmid: number, name: string): void;
  guestUpdate(parentId: string, vmid: number, patch: GuestPatch): void;
  guestSnapRemove(parentId: string, vmid: number, name: string): void;
  pveSetMgmt(parentId: string, m: { ip?: string; prefix?: number; gateway?: string; dns?: string[] }): void;

  /* Wi-Fi */
  wifiConnect(nodeId: string, apId: string, password?: string): void;
  wifiDisconnect(nodeId: string): void;
  guestBackup(parentId: string, vmid: number): void;

  /* плавающие окна */
  focusWin(key: string): void;
  openDeviceWindow(nodeId: string, tab?: string): void;
  closeDeviceWindow(nodeId: string): void;
  setDeviceWindowRect(nodeId: string, rect: Partial<Pick<DeviceWindow, "x" | "y" | "w" | "h">>): void;
  setDeviceWindowTab(nodeId: string, tab: string): void;
  toggleDeviceWindowMax(nodeId: string): void;

  /* макет */
  setSidebarRail(v: boolean): void;
  setRightCollapsed(v: boolean): void;
  setTermGeom(nodeId: string, rect: Partial<Pick<TermGeom, "x" | "y" | "w" | "h">>): void;
  toggleTermMin(nodeId: string): void;
  toggleTermMax(nodeId: string): void;
  focusTerminal(nodeId: string): void;
  /* пересобрать позиции всех плавающих окон под текущий размер экрана */
  reflowWindows(): void;

  /* веб-интерфейсы */
  openWebUi(nodeId: string, url?: string): void;
  closeWebUi(): void;
  openRdp(addr?: string): void;
  closeRdp(): void;
  openLabJson(labId?: string): void;
  closeLabJson(): void;
  setRdpAddr(addr: string): void;
  connectRdp(addr: string): void;
  setWebWinRect(rect: Partial<Pick<NonNullable<SimState["webWin"]>, "x" | "y" | "w" | "h">>): void;
  setWebWinUrl(url: string): void;

  setRightTab(tab: "inspector" | "missions" | "journal" | "diag"): void;
  runMissions(): void;
  showHint(missionId: string): void;

  setCanvasMode(m: CanvasMode): void;
  buildPath(dst: string, fromOverride?: string): void;
  clearPath(): void;
  setTraceReport(open: boolean): void;

  /* ping-инструмент: пкм по источнику → «Ping отсюда» → лкм по цели */
  startPingFrom(nodeId: string): void;
  cancelPingMode(): void;
  runPingNodes(fromId: string, toNodeId: string): void;
  clearPingResult(): void;

  journalPush(node: string, line: string): void;
  takeSnapshot(label?: string): void;
  restoreSnapshot(id: string): void;
  deleteSnapshot(id: string): void;
  exportLabJson(): void;
  exportConfigsTxt(): void;
  importLabJson(file: File): Promise<void>;
  setSetting<K extends keyof Settings>(key: K, value: Settings[K]): void;

  setPalette(open: boolean): void;
  startExam(): void;
  stopExam(finish?: boolean): void;
  injectFaults(count?: number): void;

  toast(text: string, kind?: Toast["kind"]): void;
  estClock(): number;
}

let sim: { post: (m: UiToWorker) => void } | null = null;
let simWorker: Worker | null = null;
let bootWatchdog: ReturnType<typeof setTimeout> | null = null;
let lastInitLab: import("./sim/core").LabDoc | null = null;
let storeGet: (() => SimState) | null = null;
let reqSeq = 1;
const nextReq = () => reqSeq++;

function makeFallbackHost(onMsg: (m: WorkerToUi) => void): { post: (m: UiToWorker) => void } {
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

function makeSimClient(onMsg: (m: WorkerToUi) => void): { post: (m: UiToWorker) => void } {
  let worker: Worker;
  try {
    worker = new Worker(new URL("../workers/des.worker.ts", import.meta.url));
    worker.onmessage = (e: MessageEvent<WorkerToUi>) => onMsg(e.data);
  } catch {
    // резервный режим: движок на main thread (если Worker недоступен)
    return makeFallbackHost(onMsg);
  }
  simWorker = worker;
  /* Часть сред (строгие прокси, some embedded webviews) обрезает крупные скрипты
     Worker'а — вкладка навсегда висит на «Инициализация DES-ядра…».
     Если ядро не ответило на init за 6 секунд — глушим worker и
     поднимаем движок на main thread: UI остаётся полностью рабочим. */
  worker.onerror = (e) => {
    if (!storeGet || storeGet().booted) return;
    console.warn("[sa-labs] DES-worker failed (" + (e.message || "unknown") + ") — переключаюсь на main-thread движок");
    armFallback(onMsg);
  };
  return { post: (m) => worker.postMessage(m) };
}

function armFallback(onMsg: (m: WorkerToUi) => void) {
  if (bootWatchdog) { clearTimeout(bootWatchdog); bootWatchdog = null; }
  if (simWorker) { try { simWorker.terminate(); } catch {} simWorker = null; }
  sim = makeFallbackHost(onMsg);
  storeGet?.().toast("Worker недоступен — DES-ядро запущено на главном потоке", "info");
  // повторная инициализация тем же документом
  if (lastInitLab) sim.post({ t: "init", lab: lastInitLab });
}

function armBootWatchdog(onMsg: (m: WorkerToUi) => void, lab: import("./sim/core").LabDoc) {
  lastInitLab = lab;
  if (bootWatchdog) clearTimeout(bootWatchdog);
  bootWatchdog = setTimeout(() => {
    if (storeGet && !storeGet().booted && simWorker) armFallback(onMsg);
  }, 6000);
}

let toastSeq = 1;
let journalSeq = 1;
let snapshotSeq = 1;

const SETTINGS_KEY = "salabs-settings-v1";
function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { termFont: 13, grid: true, anims: true, ...JSON.parse(raw) };
  } catch {}
  return { termFont: 13, grid: true, anims: true };
}
function saveSettings(s: Settings): void {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch {}
}

function download(name: string, text: string, mime = "application/json"): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export const useSim = create<SimState>((set, get) => {
  storeGet = get;
  const onMsg = (m: WorkerToUi) => {
    switch (m.t) {
      case "boot":
      case "topo": {
        if (bootWatchdog) { clearTimeout(bootWatchdog); bootWatchdog = null; }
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
        // окно 3.2 c — согласовано со счётчиком «кадр/3с» в режиме трафика
        const alive = get().anims.filter((a) => a.t0 + a.dur > now - 3200);
        set({ anims: [...alive, ...m.anims].slice(-160) });
        break;
      }
      case "linkStats": {
        set({ linkStats: m.stats });
        break;
      }
      case "nodefx": {
        const now = get().estClock();
        const aliveFx = get().nodeFx.filter((f) => f.t0 + f.dur > now - 1000);
        set({ nodeFx: [...aliveFx, ...m.fx].slice(-240) });
        break;
      }
      case "pingProgress": {
        // живой прогресс реального ping-инструмента (кадры анимируются на канвасе)
        const cur = get().pingResult;
        if (!cur || !cur.running || cur.fromId !== m.from || cur.dst !== m.dst) break;
        if (m.done) {
          set({ pingResult: { ...cur, running: false, sent: m.sent, received: m.received, lastRttMs: m.lastRttMs, finishedAt: performance.now() } });
          const srcName = cur.fromName, dstLabel = `${cur.toName} (${m.dst})`;
          if (m.sent > 0 && m.received === m.sent) get().toast(`ping ${m.dst} с ${srcName}: ${m.received}/${m.sent} — узел ${dstLabel} доступен`, "success");
          else if (m.sent === 0) get().toast(`ping ${m.dst}: ${srcName} не смог отправить ни одного запроса (нет адреса/маршрута или устройство не умеет ping)`, "error");
          else get().toast(`ping ${m.dst} с ${srcName}: ${m.received}/${m.sent} — ${dstLabel} не отвечает`, "error");
        } else {
          set({ pingResult: { ...cur, sent: m.sent, received: m.received, lastRttMs: m.lastRttMs } });
        }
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
          if (st.pendingExport === "download") {
            set({ pendingExport: null });
            download(`${(withMeta.meta.title || "lab").replace(/[^a-zA-Zа-яА-Я0-9-_\.]+/g, "_")}.json`, JSON.stringify(withMeta, null, 2));
            get().toast("Лаборатория выгружена в JSON", "success");
          } else if (st.pendingSnapshot) {
            set({ pendingSnapshot: false });
            const snap: Snapshot = {
              id: `snap-${snapshotSeq++}`,
              at: Date.now(),
              label: `Снимок · ${new Date().toLocaleTimeString("ru-RU")}`,
              doc: deepClone(withMeta),
              journalCount: st.journal.length,
            };
            set({ snapshots: [...st.snapshots, snap].slice(-24) });
          } else if (st.labSourceId) {
            saveLab(withMeta, withMeta.meta.id.startsWith("lab-")).then(() => st.refreshLabs());
          }
        }
        break;
      }
      case "pathResult": {
        set({ pathResult: { hops: m.hops, complete: m.complete, reason: m.reason }, pathAt: get().estClock(), pathRunning: false, traceReportOpen: true });
        break;
      }
      case "capture": {
        if (m.records.length === 0) { set({ captures: [] }); break; }
        const merged = [...get().captures, ...m.records];
        set({ captures: merged.slice(-400) });
        break;
      }
      case "configsResult": {
        set({ });
        download("sa-labs-configs.txt", m.text, "text/plain");
        get().toast("Running-config всех устройств выгружен", "success");
        break;
      }
    }
  };

  return {
    booted: false,
    nodes: [],
    links: [],
    sites: [],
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
    nodeFx: [],
    linkStats: {},

    rightTab: "inspector",
    tablesTab: 0,
    tables: null,
    missionResults: null,
    missionsRunning: false,
    hintsShown: {},

    canvasMode: "logic",
    pathFrom: null,
    pathDst: "",
    pathResult: null,
    pathAt: null,
    pathRunning: false,
    traceReportOpen: false,

    pingMode: null,
    pingResult: null,

    journal: [],
    snapshots: [],
    settings: typeof window === "undefined" ? { termFont: 13, grid: true, anims: true } : loadSettings(),
    pendingSnapshot: false,
    pendingExport: null,

    linkMode: false,
    linkFrom: null,
    linkFromPort: null,
    cableId: "utp-cat5e",
    portPick: null,
    toasts: [],

    contextMenu: null,
    deviceWindows: [],
    winZ: {},
    winZTop: 400,

    sidebarRail: true,
    rightCollapsed: false,
    termGeom: {},
    webWin: null,
    rdpWin: null,
    labJsonWin: null,

    paletteOpen: false,
    exam: null,

    async boot(labId) {
      if (sim) return;
      // восстановление макета
      try {
        const raw = localStorage.getItem("salabs-layout");
        if (raw) {
          const l = JSON.parse(raw);
          set({
            sidebarRail: l.sidebarRail ?? true,
            rightCollapsed: l.rightCollapsed ?? false,
          });
        }
      } catch {}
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
        nodes: [], links: [], sites: deepClone(doc.sites || []), captures: [], logs: [], anims: [], nodeFx: [], linkStats: {}, missionResults: null,
        selectedNodeId: null, selectedLinkId: null, terminals: [], linkMode: false, linkFrom: null,
        clock: 0, paused: false, tables: null,
        journal: [], pathResult: null, pathAt: null, pathFrom: null, pathDst: "", traceReportOpen: false,
        pingMode: null, pingResult: null,
        contextMenu: null, deviceWindows: [], portPick: null, linkFromPort: null,
        /* у лабы с миссиями сразу открываем «Миссии» — сценарий виден без блужданий по вкладкам */
        rightTab: doc.missions?.length ? "missions" : "inspector",
      });
      sim?.post({ t: "init", lab: doc });
      armBootWatchdog(onMsg, doc);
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
      set({ captures: [], logs: [], anims: [], nodeFx: [], linkStats: {}, missionResults: null, selectedNodeId: null, terminals: [] });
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

    focusWin(key) {
      set((s) => {
        const top = Math.max(s.winZTop, 400) + 1;
        if (s.winZ[key] === top) return {};
        return { winZ: { ...s.winZ, [key]: top }, winZTop: top };
      });
    },

    openTerminal(id) {
      set((s) => {
        const geom = { ...s.termGeom };
        if (!geom[id]) {
          // каскад в безопасной зоне: не поверх палитры, HUD и других окон
          const p = suggestWinPos(560, 320);
          geom[id] = { x: p.x, y: p.y, w: 560, h: 320, min: false, max: false };
        }
        // переносим в конец списка — окно поверх остальных
        const terminals = s.terminals.includes(id) ? [...s.terminals.filter((t) => t !== id), id] : [...s.terminals, id];
        return { terminals, termGeom: geom, selectedNodeId: id };
      });
      get().focusWin(`term:${id}`);
    },

    focusTerminal(id) {
      set((s) => {
        if (!s.terminals.includes(id) || s.terminals[s.terminals.length - 1] === id) return {};
        return { terminals: [...s.terminals.filter((t) => t !== id), id] };
      });
    },

    setTermGeom(nodeId, rect) {
      set((s) => {
        const base = s.termGeom[nodeId] || { x: 120, y: 96, w: 560, h: 320, min: false, max: false };
        const next = { ...base, ...rect };
        // окно не должно уезжать за экран так, чтобы заголовок стал недоступен
        const c = clampWinRect(next.x, next.y, next.w, next.h);
        return { termGeom: { ...s.termGeom, [nodeId]: { ...next, x: c.x, y: c.y } } };
      });
    },

    toggleTermMin(nodeId) {
      set((s) => ({
        termGeom: { ...s.termGeom, [nodeId]: { ...(s.termGeom[nodeId] || { x: 120, y: 96, w: 560, h: 320, min: false, max: false }), min: !(s.termGeom[nodeId]?.min ?? false) } },
      }));
    },

    toggleTermMax(nodeId) {
      set((s) => ({
        termGeom: { ...s.termGeom, [nodeId]: { ...(s.termGeom[nodeId] || { x: 120, y: 96, w: 560, h: 320, min: false, max: false }), max: !(s.termGeom[nodeId]?.max ?? false), min: false } },
      }));
    },

    openWebUi(nodeId, url) {
      const st = get();
      const n = st.nodes.find((x) => x.id === nodeId);
      if (!n) return;
      const fresh = { targetId: nodeId, url: url || "", ...suggestWinPos(760, 520), w: Math.min(760, safeWidth() - 12), h: Math.min(520, window.innerHeight - 130) };
      set({ webWin: st.webWin ? { ...st.webWin, targetId: nodeId, url: url || st.webWin.url } : fresh });
      get().focusWin("web");
    },

    closeWebUi() {
      set({ webWin: null });
    },

    openLabJson(labId) {
      set({ labJsonWin: { open: true, labId } });
      get().focusWin("labjson");
    },

    closeLabJson() {
      set({ labJsonWin: null });
    },

    openRdp(addr) {
      set({ rdpWin: { open: true, addr: addr || "" } });
      get().focusWin("rdp");
    },

    closeRdp() {
      set({ rdpWin: null });
    },

    setRdpAddr(addr) {
      set((s) => ({ rdpWin: s.rdpWin ? { ...s.rdpWin, addr } : { open: true, addr } }));
    },

    connectRdp(addr) {
      const st = get();
      const ip = addr.trim();
      const node = st.nodes.find((n) => n.ports.some((p) => p.ip === ip));
      if (!node) { get().toast(`mstsc: адрес «${ip}» не найден в сети (DNS_PROBE_FINISHED_NXDOMAIN)`, "error"); return; }
      if (!node.powered) { get().toast(`mstsc: ${node.hostname} не отвечает (нет питания)`, "error"); return; }
      if (!node.os?.includes("Windows")) { get().toast(`mstsc: ${node.hostname} (${node.os || "ОС не установлена"}) — RDP доступен только на Windows`, "error"); return; }
      set({ rdpWin: { open: true, addr: ip, connectedTo: node.id } });
      get().focusWin("rdp");
      requestTables(node.id, (t) => {
        const w = t?.windows;
        if (w && !w.rdpEnabled) {
          get().toast(`mstsc: подключение отклонено — RDP отключён на ${node.hostname} (Параметры → Удалённый рабочий стол)`, "error");
          set({ rdpWin: { open: true, addr: ip } });
          return;
        }
        const rule = w?.firewall?.rules?.find((r) => r.name.includes("Remote Desktop"));
        if (w?.firewall?.enabled && rule && !rule.enabled) {
          get().toast(`mstsc: подключение отклонено — брандмауэр Windows блокирует TCP 3389`, "error");
          set({ rdpWin: { open: true, addr: ip } });
        } else {
          get().toast(`RDP-сессия установлена: ${node.hostname} (${ip})`, "success");
        }
      });
    },

    setWebWinRect(rect) {
      set((s) => {
        if (!s.webWin) return { webWin: null };
        const next = { ...s.webWin, ...rect };
        const c = clampWinRect(next.x, next.y, next.w, next.h);
        return { webWin: { ...next, x: c.x, y: c.y } };
      });
    },

    setWebWinUrl(url) {
      set((s) => ({ webWin: s.webWin ? { ...s.webWin, url } : null }));
    },
    closeTerminal(id) {
      set((s) => ({ terminals: s.terminals.filter((t) => t !== id) }));
    },

    addNode(type, osPreset) {
      const st = get();
      const names: Record<NodeType, string> = {
        pc: "PC", server: "SRV", laptop: "LT", phone: "PH", pi: "PI", "switch-l2": "SW", "switch-l3": "SW-L3", router: "R", firewall: "FW", proxmox: "PVE", pdu: "PDU", ups: "UPS",
        printer: "PRN", ap: "AP", cloud: "ISP", nas: "NAS", camera: "CAM", mikrotik: "MT",
      };
      const count = st.nodes.filter((n) => n.type === type).length + 1;
      const id = uid(type.split("-")[0]);
      const label = `${names[type]}-${count}`;
      const x = 260 + Math.round(Math.random() * 260);
      const y = 200 + Math.round(Math.random() * 180);
      const os = osPreset ?? (type === "pc" || type === "laptop" || type === "phone" || type === "server" || type === "pi" ? "none" : undefined);
      sim?.post({ t: "addNode", id, type, label, x, y, os });
      set({ labDirty: true });
      if (os === "none") {
        get().toast(`${label} добавлена «голая железяка» — двойной клик → Система → Установить ОС`, "info");
      } else {
        get().toast(`Добавлено устройство ${label}`, "info");
      }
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
          deviceWindows: st.deviceWindows.filter((w) => w.nodeId !== id),
          labDirty: true,
        });
        get().toast("Устройство удалено", "info");
      }
    },

    startLink(fromNodeId?: string) {
      if (fromNodeId && !get().linkMode) {
        // «Кабель отсюда»: включаем режим с предвыбранным источником —
        // остаётся кликнуть подсвеченное устройство и выбрать его порт
        set({ linkMode: true, linkFrom: fromNodeId, linkFromPort: null, portPick: null });
        get().toast(`Источник: ${get().nodes.find((n) => n.id === fromNodeId)?.label ?? fromNodeId} — кликните его на канвасе и выберите порт`, "info");
        return;
      }
      set((s) => ({ linkMode: !s.linkMode, linkFrom: null, linkFromPort: null, portPick: null }));
    },

    setLinkCable(id) {
      set({ cableId: id });
      const st = get();
      if (st.linkMode && st.linkFrom) {
        // при смене кабеля в середине — начать сначала
        set({ linkFrom: null, linkFromPort: null });
      }
    },

    /** модификация железа: замена CPU/ОЗУ/диска/GPU с сохранением в лабу */
    hwUpgrade(nodeId, patch) {
      const reqId = nextReq();
      sim?.post({ t: "hwSet", nodeId, patch, reqId });
      set({ labDirty: true });
      setTimeout(() => { requestTables(nodeId, () => void 0); }, 500);
    },

    /** перекладка кабеля по факту расстояния (после переноса устройств) */
    relengthLink(linkId) {
      const reqId = nextReq();
      sim?.post({ t: "relengthLink", linkId, reqId });
      set({ labDirty: true });
    },

    linkPortPick(nodeId, screenX, screenY) {
      set({ portPick: { nodeId, screenX, screenY } });
    },

    closePortPick() {
      set({ portPick: null });
    },

    pickPort(port) {
      const st = get();
      if (!st.portPick) return;
      const nodeId = st.portPick.nodeId;
      if (!st.linkFrom) {
        // первый конец кабеля
        set({ linkFrom: nodeId, linkFromPort: port, portPick: null });
        get().toast(`Порт ${port} готов — выберите второе устройство`, "info");
        return;
      }
      if (st.linkFrom === nodeId) {
        set({ portPick: null });
        return;
      }
      // второй конец — соединяем с учётом выбранного кабеля
      const from = st.linkFrom, fromPort = st.linkFromPort || undefined;
      const nodeA = st.nodes.find((n) => n.id === from);
      const nodeB = st.nodes.find((n) => n.id === nodeId);
      const freeA = fromPort ? null : nodeA?.ports.find((p) => !p.connected && p.portKind === "eth");
      const freeB = nodeB?.ports.find((p) => !p.connected && p.portKind === "eth");
      const aPort = fromPort || freeA?.name;
      const bPort = port || freeB?.name;
      set({ portPick: null, linkFrom: null, linkFromPort: null, linkMode: false, labDirty: true });
      if (!aPort || !bPort) {
        get().toast("Нет свободных портов — выберите другие порты или устройство", "error");
        return;
      }
      sim?.post({ t: "addLink", fromNode: from, fromPort: aPort, toNode: nodeId, toPort: bPort, cable: st.cableId, reqId: nextReq() });
    },

    canvasClickNode(id) {
      const st = get();
      if (st.linkMode) {
        // выбор порта открывает канвас (координаты экрана известны только там)
        if (!st.linkFrom || st.linkFrom === id || (st.linkFrom && st.linkFromPort)) {
          if (st.linkFrom && st.linkFrom !== id && st.linkFromPort) {
            // оба конца выбраны — второй конец выбирается через pickPort после клика по второму узлу
            set({ selectedNodeId: id, selectedLinkId: null });
            return;
          }
        }
        set({ selectedNodeId: id, selectedLinkId: null });
      } else {
        set({ selectedNodeId: id, selectedLinkId: null });
      }
    },

    canvasClickLink(id) {
      set({ selectedLinkId: id, selectedNodeId: null });
    },

    openContextMenu(x, y, kind, id) {
      if (kind === "node") set({ selectedNodeId: id ?? null, selectedLinkId: null });
      if (kind === "link") set({ selectedLinkId: id ?? null, selectedNodeId: null });
      set({ contextMenu: { x, y, kind, id } });
    },

    closeContextMenu() {
      set({ contextMenu: null });
    },

    renameNode(id, hostname) {
      if (!hostname.trim()) return;
      sim?.post({ t: "rename", id, hostname: hostname.trim() });
      set({ labDirty: true });
      get().toast(`Устройство переименовано: ${hostname.trim()}`, "success");
    },

    togglePower(id) {
      const st = get();
      const n = st.nodes.find((x) => x.id === id);
      const on = !(n?.powered ?? true);
      sim?.post({ t: "power", nodeId: id, on });
      set({ labDirty: true });
      get().toast(on ? `${n?.hostname || id}: питание включено` : `${n?.hostname || id}: питание отключено`, on ? "success" : "warning");
    },

    installOs(nodeId, distro) {
      const st = get();
      const n = st.nodes.find((x) => x.id === nodeId);
      if (!n) return;
      sim?.post({ t: "installOs", nodeId, distro });
      get().openTerminal(nodeId);
      get().toast(`${n.hostname}: начата установка ${distro}`, "info");
    },

    /* ---------- площадки: физическая география сети ---------- */

    /** обновить список площадок в lab-документе и в воркере */
    commitSites(sites: SiteCfg[]) {
      const st = get();
      if (!st.lab) return;
      set({ sites, lab: { ...st.lab, sites: deepClone(sites) }, labDirty: true });
      sim?.post({ t: "labSites", sites: deepClone(sites) });
    },

    siteAdd(kind) {
      const st = get();
      const n = st.sites.filter((s) => s.kind === kind).length + 1;
      const meta = SITE_KINDS.find((k) => k.kind === kind);
      const label = meta?.label || "Площадка";
      const id = uid("site");
      // автопозиция: уровни иерархии сверху вниз (провайдер → квартира)
      const level = meta?.level ?? 3;
      const rowY = 60 + level * 250;
      const sameKind = st.sites.filter((s) => s.kind === kind);
      const x = sameKind.length ? Math.max(...sameKind.map((s) => s.x)) + 340 : 140 + level * 60;
      const site: SiteCfg = { id, name: `${label} ${n}`, kind, x: Math.round(x), y: Math.round(rowY) };
      get().commitSites([...st.sites, site]);
      get().toast(`Площадка «${site.name}» добавлена — переносите устройства правым кликом → «Разместить на площадке»`, "info");
    },

    siteUpdate(id, patch) {
      const st = get();
      const sites = st.sites.map((s) => (s.id === id ? { ...s, ...patch } : s));
      // запрет циклических родителей
      const byId = new Map(sites.map((s) => [s.id, s]));
      const hasCycle = (sid: string): boolean => {
        let cur = byId.get(sid), hops = 0;
        while (cur?.parent && hops < 16) { cur = byId.get(cur.parent); hops++; if (cur && cur.id === sid) return true; }
        return false;
      };
      const clean = sites.map((s) => (hasCycle(s.id) ? { ...s, parent: undefined } : s));
      get().commitSites(clean);
    },

    siteMove(id, x, y, moveMembers = true) {
      const st = get();
      const site = st.sites.find((s) => s.id === id);
      if (!site) return;
      const dx = Math.round(x - site.x), dy = Math.round(y - site.y);
      const sites = st.sites.map((s) => (s.id === id ? { ...s, x: Math.round(x), y: Math.round(y) } : s));
      set({ sites, lab: st.lab ? { ...st.lab, sites: deepClone(sites) } : st.lab, labDirty: true });
      if (moveMembers && (dx || dy)) {
        const members = st.nodes.filter((n) => n.site === id && !n.guestOf);
        for (const m of members) {
          const np = { x: Math.max(0, m.position.x + dx), y: Math.max(0, m.position.y + dy) };
          sim?.post({ t: "moveNode", id: m.id, x: np.x, y: np.y });
        }
        if (members.length) {
          set((s) => ({
            nodes: s.nodes.map((n) => {
              const mm = members.find((m) => m.id === n.id);
              return mm ? { ...n, position: { x: Math.max(0, n.position.x + dx), y: Math.max(0, n.position.y + dy) } } : n;
            }),
          }));
        }
      }
      if (!st.lab?.sites) sim?.post({ t: "labSites", sites: deepClone(sites) });
    },

    siteDelete(id) {
      const st = get();
      // отвязать устройства и дочерние площадки
      for (const n of st.nodes.filter((n) => n.site === id)) {
        sim?.post({ t: "setNodeSite", id: n.id, site: null });
      }
      const sites = st.sites.filter((s) => s.id !== id).map((s) => (s.parent === id ? { ...s, parent: undefined } : s));
      set((s) => ({ nodes: s.nodes.map((n) => (n.site === id ? { ...n, site: undefined } : n)) }));
      get().commitSites(sites);
      get().toast("Площадка удалена, устройства отвязаны", "info");
    },

    siteAutoLayout() {
      const st = get();
      const levels = ["isp", "dc", "pop", "office", "city", "house", "flat"] as SiteKind[];
      const ROW_Y = [60, 320, 580, 580, 840, 1100, 1360];
      const perLevel: Record<string, SiteCfg[]> = {};
      for (const s of st.sites) (perLevel[s.kind] = perLevel[s.kind] || []).push(s);
      const out: SiteCfg[] = [];
      levels.forEach((kind, li) => {
        const arr = perLevel[kind] || [];
        const span = Math.max(520, arr.length * 320);
        arr.forEach((s, i) => {
          out.push({ ...s, x: Math.round(120 + (arr.length === 1 ? span / 2 - 120 : (i * span) / arr.length)), y: ROW_Y[li] });
        });
      });
      // площадки неизвестных типов — внизу
      const rest = st.sites.filter((s) => !levels.includes(s.kind));
      rest.forEach((s, i) => out.push({ ...s, x: 120 + i * 320, y: 1620 }));
      get().commitSites(out);
      get().toast("Площадки расставлены по уровням иерархии", "success");
    },

    assignNodeSite(nodeId, siteId) {
      const st = get();
      const n = st.nodes.find((x) => x.id === nodeId);
      if (!n) return;
      sim?.post({ t: "setNodeSite", id: nodeId, site: siteId });
      if (siteId) {
        const site = st.sites.find((s) => s.id === siteId);
        if (site) {
          // занять свободный слот внутри площадки
          const members = st.nodes.filter((x) => x.site === siteId && x.id !== nodeId && !x.guestOf);
          const col = members.length % 3, row = Math.floor(members.length / 3);
          const nx = Math.round(site.x + 28 + col * 128), ny = Math.round(site.y + 64 + row * 124);
          sim?.post({ t: "moveNode", id: nodeId, x: nx, y: ny });
        }
        const sname = st.sites.find((s) => s.id === siteId)?.name || siteId;
        get().toast(`${n.hostname}: размещено на «${sname}»`, "success");
      } else {
        get().toast(`${n.hostname}: отвязано от площадок`, "info");
      }
      set({ labDirty: true });
    },

    guestCreate(parentId, g) {
      sim?.post({ t: "addGuest", parentId, guest: deepClone(g) });
      set({ labDirty: true });
    },

    guestRemove(parentId, vmid) {
      const gid = `${parentId}-v${vmid}`;
      set((s) => ({ terminals: s.terminals.filter((t) => t !== gid) }));
      sim?.post({ t: "removeGuest", parentId, vmid });
      set({ labDirty: true });
    },

    guestState(parentId, vmid, state) {
      sim?.post({ t: "guestState", parentId, vmid, state });
      set({ labDirty: true });
      if (state === "running") get().toast(`Гость ${vmid} запущен`, "success");
    },

    guestSnapshot(parentId, vmid, name) {
      sim?.post({ t: "guestSnapshot", parentId, vmid, name: name.replace(/[^a-zA-Z0-9_-]/g, "_") || "snap" });
      set({ labDirty: true });
      get().toast(`Снимок «${name}» создан`, "success");
    },

    guestRollback(parentId, vmid, name) {
      const reqId = nextReq();
      sim?.post({ t: "guestRollback", parentId, vmid, name, reqId });
      set({ labDirty: true });
    },

    guestUpdate(parentId, vmid, patch) {
      const reqId = nextReq();
      sim?.post({ t: "guestUpdate", parentId, vmid, patch, reqId });
      set({ labDirty: true });
    },

    guestSnapRemove(parentId, vmid, name) {
      sim?.post({ t: "guestSnapRemove", parentId, vmid, name });
      set({ labDirty: true });
      get().toast(`Снимок «${name}» удалён`, "info");
    },

    pveSetMgmt(parentId, m) {
      sim?.post({ t: "pveMgmt", parentId, ...m });
      set({ labDirty: true });
    },

    guestBackup(parentId, vmid) {
      sendCli(parentId, `vzdump ${vmid}`);
    },

    wifiConnect(nodeId, apId, password) {
      const st = get();
      const n = st.nodes.find((x) => x.id === nodeId);
      const ap = st.nodes.find((x) => x.id === apId);
      if (!n || !ap || ap.ssid === undefined) return;
      sim?.post({ t: "wifiConnect", nodeId, apId, password });
      set({ labDirty: true });
      get().toast(`${n.hostname}: подключение к Wi-Fi «${ap.ssid}»…`, "info");
    },

    wifiDisconnect(nodeId) {
      sim?.post({ t: "wifiDisconnect", nodeId });
      set({ labDirty: true });
    },

    openDeviceWindow(nodeId, tab) {
      const st = get();
      const existing = st.deviceWindows.find((w) => w.nodeId === nodeId);
      const isPve = st.nodes.find((n) => n.id === nodeId)?.type === "proxmox";
      if (existing) {
        set({ deviceWindows: st.deviceWindows.map((w) => w.nodeId === nodeId && tab ? { ...w, tab } : w), selectedNodeId: nodeId });
        get().focusWin(`dw:${nodeId}`);
        return;
      }
      const w: DeviceWindow = {
        nodeId,
        ...suggestWinPos(isPve ? 920 : 460, isPve ? 620 : 380),
        w: isPve ? Math.min(920, safeWidth() - 12) : 460,
        h: isPve ? Math.min(620, window.innerHeight - 130) : 380,
        tab: tab || (isPve ? "proxmox" : "overview"),
        maximized: false,
      };
      set({ deviceWindows: [...st.deviceWindows, w], selectedNodeId: nodeId, selectedLinkId: null });
      get().focusWin(`dw:${nodeId}`);
    },

    closeDeviceWindow(nodeId) {
      set((s) => ({ deviceWindows: s.deviceWindows.filter((w) => w.nodeId !== nodeId) }));
    },

    setDeviceWindowRect(nodeId, rect) {
      set((s) => ({
        deviceWindows: s.deviceWindows.map((w) => {
          if (w.nodeId !== nodeId) return w;
          const next = { ...w, ...rect };
          const c = clampWinRect(next.x, next.y, next.w, next.h);
          return { ...next, x: c.x, y: c.y };
        }),
      }));
    },

    setDeviceWindowTab(nodeId, tab) {
      set((s) => ({ deviceWindows: s.deviceWindows.map((w) => w.nodeId === nodeId ? { ...w, tab } : w) }));
    },

    toggleDeviceWindowMax(nodeId) {
      set((s) => ({ deviceWindows: s.deviceWindows.map((w) => w.nodeId === nodeId ? { ...w, maximized: !w.maximized } : w) }));
    },

    setSidebarRail(v) {
      set({ sidebarRail: v });
      try { localStorage.setItem("salabs-layout", JSON.stringify({ sidebarRail: v, rightCollapsed: get().rightCollapsed })); } catch {}
    },

    /* размер окна браузера изменился — удерживаем все окна в пределах экрана
       и оповещаем компоненты с локальными координатами (RDP/LabJSON/трейс) */
    reflowWindows() {
      set((s) => {
        // собираем все открытые окна и «расселяем» их: без наложений друг на друга
        const boxes: WinBox[] = [];
        for (const w of s.deviceWindows) if (!w.maximized) boxes.push({ key: `dw:${w.nodeId}`, x: w.x, y: w.y, w: w.w, h: w.h, z: s.winZ[`dw:${w.nodeId}`] ?? 400 });
        for (const id of s.terminals) {
          const g = s.termGeom[id];
          if (g && !g.max && !g.min) boxes.push({ key: `term:${id}`, x: g.x, y: g.y, w: g.w, h: g.h, z: s.winZ[`term:${id}`] ?? 400 });
        }
        if (s.webWin) boxes.push({ key: "web", x: s.webWin.x, y: s.webWin.y, w: s.webWin.w, h: s.webWin.h, z: s.winZ["web"] ?? 400 });
        // зона уведомлений — тоже занятая территория (окна не должны прятаться под тостами)
        const tz = toastZone();
        if (tz) boxes.push(tz);
        const settled = new Map(settleWindows(boxes).map((b) => [b.key, b]));
        const deviceWindows = s.deviceWindows.map((w) => {
          if (w.maximized) return w;
          const b = settled.get(`dw:${w.nodeId}`);
          return b ? { ...w, x: b.x, y: b.y } : w;
        });
        const termGeom = { ...s.termGeom };
        for (const id of s.terminals) {
          const g = termGeom[id];
          const b = settled.get(`term:${id}`);
          if (g && b && !g.max && !g.min) termGeom[id] = { ...g, x: b.x, y: b.y };
          else if (g) {
            const c = clampWinRect(g.x, g.y, g.w, g.h);
            termGeom[id] = { ...g, x: c.x, y: c.y };
          }
        }
        const webWin = s.webWin ? (() => {
          const b = settled.get("web");
          return b ? { ...s.webWin!, x: b.x, y: b.y } : s.webWin!;
        })() : null;
        return { termGeom, deviceWindows, webWin };
      });
      try { window.dispatchEvent(new Event("salabs-reflow")); } catch {}
    },

    setRightCollapsed(v) {
      set({ rightCollapsed: v });
      try { localStorage.setItem("salabs-layout", JSON.stringify({ sidebarRail: get().sidebarRail, rightCollapsed: v })); } catch {}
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

    setCanvasMode(m) {
      set({ canvasMode: m, pathResult: m === "routes" ? get().pathResult : null, pathAt: m === "routes" ? get().pathAt : null });
    },

    buildPath(dst, fromOverride) {
      const st = get();
      const from = fromOverride || st.selectedNodeId || st.nodes.find((n) => n.type === "pc")?.id || null;
      if (!from) { get().toast("Выберите исходное устройство на канвасе", "warning"); return; }
      if (!dst.trim()) { get().toast("Укажите IP назначения", "warning"); return; }
      set({ pathFrom: from, pathDst: dst, pathRunning: true });
      sim?.post({ t: "path", from, dst: dst.trim(), reqId: nextReq() });
    },

    clearPath() {
      set({ pathResult: null, pathAt: null, pathFrom: null, pathDst: "", traceReportOpen: false });
    },

    setTraceReport(open) {
      set({ traceReportOpen: open });
      if (open) get().focusWin("trace");
    },

    /* ---------- ping-инструмент ---------- */

    startPingFrom(nodeId) {
      const st = get();
      const n = st.nodes.find((x) => x.id === nodeId);
      if (!n) return;
      if (st.linkMode) st.startLink(); // выйти из режима кабеля
      set({ pingMode: { fromId: nodeId }, pingResult: null });
      get().toast(`Ping из ${n.hostname}: кликните (ЛКМ) устройство-цель`, "info");
    },

    cancelPingMode() {
      set({ pingMode: null });
    },

    runPingNodes(fromId, toNodeId) {
      const st = get();
      const from = st.nodes.find((x) => x.id === fromId);
      const to = st.nodes.find((x) => x.id === toNodeId);
      if (!from || !to || from.id === to.id) return;
      // цель: первый интерфейс с адресом; у L2-коммутатора без mgmt IP ping невозможен
      const ipPort = to.ports.find((p) => p.ip);
      if (!ipPort?.ip) {
        get().toast(`${to.hostname}: нет IP-адреса — ping невозможен (у L2-коммутатора пингуют mgmt-адрес)`, "warning");
        set({ pingMode: null });
        return;
      }
      set({
        pingMode: null,
        pingResult: { fromId: from.id, fromName: from.hostname, toId: to.id, toName: to.hostname, dst: ipPort.ip, running: true },
      });
      sim?.post({ t: "pingTool", from: from.id, dst: ipPort.ip, count: 4, reqId: nextReq() });
    },

    clearPingResult() {
      set({ pingResult: null });
    },

    journalPush(node, line) {
      const st = get();
      if (!line.trim()) return;
      const entry: JournalEntry = { n: journalSeq++, at: Date.now(), node, line };
      const journal = [...st.journal, entry].slice(-400);
      set({ journal });
      // автоснимок каждые 12 команд
      const lastSnap = st.snapshots.length ? st.snapshots[st.snapshots.length - 1].journalCount : 0;
      if (journal.length - lastSnap >= 12) get().takeSnapshot();
    },

    takeSnapshot(label) {
      set({ pendingSnapshot: true });
      sim?.post({ t: "export", reqId: nextReq() });
      if (label) get().toast(label, "info");
    },

    restoreSnapshot(id) {
      const st = get();
      const snap = st.snapshots.find((s) => s.id === id);
      if (!snap) return;
      st.loadLabDoc(deepClone(snap.doc), st.labSourceId ?? undefined);
      st.toast(`Откат к снимку «${snap.label}»`, "success");
    },

    deleteSnapshot(id) {
      set((s) => ({ snapshots: s.snapshots.filter((x) => x.id !== id) }));
    },

    exportLabJson() {
      set({ pendingExport: "download" });
      sim?.post({ t: "export", reqId: nextReq() });
    },

    exportConfigsTxt() {
      sim?.post({ t: "exportConfigs", reqId: nextReq() });
    },

    async importLabJson(file) {
      try {
        const text = await file.text();
        const doc = JSON.parse(text) as LabDoc;
        if (!doc || !Array.isArray(doc.nodes) || !doc.meta || typeof doc.meta.title !== "string") {
          throw new Error("неверный формат: ожидался JSON лаборатории SA Labs");
        }
        const id = uid("lab");
        const fixed: LabDoc = {
          ...doc,
          version: doc.version || "1.1",
          simulation: doc.simulation || { seed: 42 },
          meta: { ...doc.meta, id },
          links: doc.links || [],
          missions: doc.missions || [],
        };
        get().loadLabDoc(fixed, id);
        saveLab(fixed).then(() => get().refreshLabs());
        localStorage.setItem("salabs-lastlab", id);
        get().toast(`Импортировано: ${fixed.meta.title}`, "success");
      } catch (err) {
        get().toast(`Импорт не удался: ${(err as Error).message}`, "error");
      }
    },

    setSetting(key, value) {
      const next = { ...get().settings, [key]: value };
      set({ settings: next });
      saveSettings(next);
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
      set((s) => ({ toasts: [...s.toasts, { id, text, kind }].slice(-3) }));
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
  // страховка от утечки: воркер не ответил (узел удалён, пауза) — снимаем через 10 с
  pendingTimeouts.set(req, window.setTimeout(() => { pendingComplete.delete(req); pendingHelp.delete(req); pendingTimeouts.delete(req); }, 10000));
  sim?.post({ t: "complete", nodeId, line, reqId: req });
}
export function requestHelp(nodeId: string, line: string, cb: (lines: string[]) => void): void {
  const req = nextReq();
  pendingHelp.set(req, cb);
  pendingTimeouts.set(req, window.setTimeout(() => { pendingComplete.delete(req); pendingHelp.delete(req); pendingTimeouts.delete(req); }, 10000));
  sim?.post({ t: "help", nodeId, line, reqId: req });
}
const pendingComplete = new Map<number, (r: { completed?: string; lines?: string[] }) => void>();
const pendingHelp = new Map<number, (lines: string[]) => void>();
const pendingTimeouts = new Map<number, number>();

export function dispatchPending(reqId: number, kind: "complete" | "help", payload: any): void {
  const to = pendingTimeouts.get(reqId);
  if (to !== undefined) { clearTimeout(to); pendingTimeouts.delete(reqId); }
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
/* Отладочный мост (для консоли браузера): window.saLabs.sendCli("pc-vasya", "ping 8.8.8.8") */
if (typeof window !== "undefined") {
  (window as any).saLabs = {
    sendCli,
    state: () => useSim.getState(),
    nodes: () => useSim.getState().nodes.map((n) => ({ id: n.id, name: n.hostname, type: n.type })),
    tables: (nodeId: string) => new Promise((res) => requestTables(nodeId, (t) => res(t))),
  };
}
