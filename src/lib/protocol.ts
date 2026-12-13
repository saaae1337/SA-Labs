/* SA Labs — протокол обмена UI <-> DES-воркер */
import { CaptureRecord, LabDoc, LogRecord, TopoLinkView, TopoNodeView } from "./sim/core";

export type UiToWorker =
  | { t: "init"; lab: LabDoc }
  | { t: "reset" }
  | { t: "addNode"; id: string; type: string; label: string; x: number; y: number }
  | { t: "removeNode"; id: string }
  | { t: "moveNode"; id: string; x: number; y: number }
  | { t: "addLink"; fromNode: string; fromPort: string; toNode: string; toPort: string; reqId: number }
  | { t: "removeLink"; linkId: string }
  | { t: "cli"; nodeId: string; line: string }
  | { t: "cliKey"; nodeId: string; key: "ctrlc" | "ctrld" | "tab" | "question"; line?: string }
  | { t: "complete"; nodeId: string; line: string; reqId: number }
  | { t: "help"; nodeId: string; line: string; reqId: number }
  | { t: "speed"; speed: number }
  | { t: "pause"; paused: boolean }
  | { t: "step"; ms: number }
  | { t: "nodeTables"; nodeId: string; reqId: number }
  | { t: "missions"; reqId: number }
  | { t: "export"; reqId: number }
  | { t: "faults"; count: number; reqId: number }
  | { t: "path"; from: string; dst: string; reqId: number }
  | { t: "exportConfigs"; reqId: number };

export interface NodeTables {
  nodeId: string;
  hostname: string;
  type: string;
  interfaces: {
    name: string; mac: string; ip?: string; prefix?: number; adminUp: boolean; operUp: boolean;
    mode?: string; vlan?: number; allowedVlans?: number[]; description?: string;
    nat?: "inside" | "outside";
    aclIn?: number; aclOut?: number;
    counters: { rx: number; tx: number; errors: number; drops: number };
    stpRole?: string; stpState?: string; portfast?: boolean; connected?: string;
  }[];
  arp: { ip: string; mac: string; port: string; age: number }[];
  mac: { vlan: string; mac: string; port: string }[];
  routes: { net: string; prefix: number; type: string; nextHop?: string; iface?: string; ad: number; metric: number }[];
  vlans: { id: number; name: string }[];
  cliHistory: string[];
  services?: { unit: string; running: boolean; desc: string }[];
  dhcpLeases?: { ip: string; mac: string; hostname?: string; expiresMin: number }[];
  natTranslations?: { proto: string; inside: string; outside: string; dst: string; expiresSec: number; static?: boolean }[];
  acls?: { num: number; applied: string; rules: string[] }[];
  ospf?: {
    pid: number; routerId: string;
    neighbors: { routerId: string; ip: string; iface: string; state: string }[];
    lsas: number; networks: number; areas: number;
  };
}

export type WorkerToUi =
  | { t: "boot"; nodes: TopoNodeView[]; links: TopoLinkView[]; clock: number }
  | { t: "topo"; nodes: TopoNodeView[]; links: TopoLinkView[]; clock: number }
  | { t: "out"; nodeId: string; text: string; nl: boolean }
  | { t: "clear"; nodeId: string }
  | { t: "clock"; clock: number; paused: boolean; speed: number }
  | { t: "anim"; anims: { id: number; linkId: string; dir: 1 | -1; proto: string; t0: number; dur: number; kind: string }[] }
  | { t: "capture"; records: CaptureRecord[] }
  | { t: "logs"; records: LogRecord[] }
  | { t: "completeResult"; reqId: number; completed?: string; lines?: string[] }
  | { t: "helpResult"; reqId: number; lines: string[] }
  | { t: "linkResult"; reqId: number; ok: boolean; reason?: string; linkId?: string }
  | { t: "tables"; reqId: number; tables: NodeTables | null }
  | { t: "missionsResult"; reqId: number; missions: { id: string; title: string; allPass: boolean; checks: { desc: string; pass: boolean; detail: string }[] }[] }
  | { t: "exportResult"; reqId: number; doc: LabDoc | null }
  | { t: "faultsResult"; reqId: number; applied: string[] }
  | { t: "pathResult"; reqId: number; hops: { node: string; hostname: string; type: string; iface?: string; via?: string }[]; complete: boolean; reason?: string }
  | { t: "configsResult"; reqId: number; text: string }
  | { t: "log"; severity: LogRecord["severity"]; text: string; node?: string };
