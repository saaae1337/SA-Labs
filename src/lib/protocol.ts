/* SA Labs — протокол обмена UI <-> DES-воркер */
import { CaptureRecord, LabDoc, LogRecord, TopoLinkView, TopoNodeView } from "./sim/core";

/** патч конфигурации гостя Proxmox (Hardware/Network диалоги web-UI) */
export interface GuestPatch {
  name?: string;
  cores?: number;
  ramMiB?: number;
  diskGiB?: number;
  bridge?: string;
  vlan?: number;
  ipCfg?: { ip?: string; prefix?: number; gateway?: string; dhcp?: boolean };
  netModel?: string;
}

export type UiToWorker =
  | { t: "init"; lab: LabDoc }
  | { t: "reset" }
  | { t: "addNode"; id: string; type: string; label: string; x: number; y: number; os?: string }
  | { t: "removeNode"; id: string }
  | { t: "rename"; id: string; hostname: string }
  | { t: "moveNode"; id: string; x: number; y: number }
  | { t: "setNodeSite"; id: string; site: string | null }
  | { t: "labSites"; sites: import("./sim/core").SiteCfg[] }
  | { t: "addLink"; fromNode: string; fromPort: string; toNode: string; toPort: string; reqId: number; cable?: string; lengthM?: number }
  | { t: "relengthLink"; linkId: string; reqId: number }
  | { t: "removeLink"; linkId: string }
  | { t: "cli"; nodeId: string; line: string }
  | { t: "cliKey"; nodeId: string; key: "ctrlc" | "ctrld" | "tab" | "question"; line?: string }
  | { t: "complete"; nodeId: string; line: string; reqId: number }
  | { t: "help"; nodeId: string; line: string; reqId: number }
  | { t: "speed"; speed: number }
  | { t: "pause"; paused: boolean }
  | { t: "step"; ms: number }
  | { t: "installOs"; nodeId: string; distro: string }
  | { t: "power"; nodeId: string; on: boolean }
  | { t: "addGuest"; parentId: string; guest: import("./sim/core").GuestCfg }
  | { t: "removeGuest"; parentId: string; vmid: number }
  | { t: "guestState"; parentId: string; vmid: number; state: "stopped" | "running" }
  | { t: "guestSnapshot"; parentId: string; vmid: number; name: string }
  | { t: "guestRollback"; parentId: string; vmid: number; name: string; reqId: number }
  | { t: "guestUpdate"; parentId: string; vmid: number; patch: GuestPatch; reqId: number }
  | { t: "guestSnapRemove"; parentId: string; vmid: number; name: string }
  | { t: "pveMgmt"; parentId: string; ip?: string; prefix?: number; gateway?: string; dns?: string[] }
  | { t: "hwSet"; nodeId: string; patch: { cpuId?: string; gpuId?: string; ramKitId?: string; diskKitId?: string }; reqId: number }
  | { t: "wifiConnect"; nodeId: string; apId: string; password?: string }
  | { t: "wifiDisconnect"; nodeId: string }
  | { t: "nodeTables"; nodeId: string; reqId: number }
  | { t: "missions"; reqId: number }
  | { t: "export"; reqId: number }
  | { t: "faults"; count: number; reqId: number }
  | { t: "path"; from: string; dst: string; reqId: number }
  | { t: "pingTool"; from: string; dst: string; count: number; reqId: number }
  | { t: "exportConfigs"; reqId: number };

export interface NodeTables {
  nodeId: string;
  hostname: string;
  type: string;
  os?: { kind: string; state: string; distro: string };
  powered?: boolean;
  guestOf?: { parentId: string; vmid: number; kind: string };
  hardware?: { platform: string; cores: number; ramMiB: number; diskGiB: number };
  interfaces: {
    name: string; mac: string; ip?: string; prefix?: number; ip6?: string; prefix6?: number; gateway?: string; adminUp: boolean; operUp: boolean;
    mode?: string; vlan?: number; allowedVlans?: number[]; description?: string;
    nat?: "inside" | "outside";
    aclIn?: number; aclOut?: number;
    connector?: string; portKind?: string; speedMbps?: number; zone?: string;
    cable?: { name: string; speedMbps: number; length: number; peer?: string; peerPort?: string };
    counters: { rx: number; tx: number; errors: number; drops: number };
    stpRole?: string; stpState?: string; portfast?: boolean; connected?: string;
  }[];
  arp: { ip: string; mac: string; port: string; age: number }[];
  mac: { vlan: string; mac: string; port: string }[];
  routes: { net: string; prefix: number; type: string; nextHop?: string; iface?: string; ad: number; metric: number }[];
  vlans: { id: number; name: string }[];
  cliHistory: string[];
  lldp?: { port: string; sysName: string; portId: string; sysDesc: string; ageSec: number; ttlSec: number }[];
  services?: { unit: string; running: boolean; desc: string }[];
  dhcpLeases?: { ip: string; mac: string; hostname?: string; expiresMin: number }[];
  natTranslations?: { proto: string; inside: string; outside: string; dst: string; expiresSec: number; static?: boolean }[];
  acls?: { num: number; applied: string; rules: string[] }[];
  ospf?: {
    pid: number; routerId: string;
    neighbors: { routerId: string; ip: string; iface: string; state: string }[];
    lsas: number; networks: number; areas: number;
  };
  proxmox?: {
    version: string;
    usage?: { ramUsedMiB: number; coresUsed: number; diskUsedGiB: number; ramTotalMiB: number; coresTotal: number; diskTotalGiB: number };
    guests: { vmid: number; kind: "vm" | "ct"; name: string; state: string; osKind: string; distro: string; cores: number; ramMiB: number; diskGiB: number; bridge: string; vlan: number; ipCfg?: { ip?: string; prefix?: number; gateway?: string }; snapshots?: { name: string; at: number }[] }[];
    storage: { name: string; type: string; totalGiB: number; usedGiB: number }[];
    backups?: { vmid: number; file: string; sizeGiB: number; at: number }[];
  };
  windows?: {
    distro: string;
    computerName?: string;
    workgroup?: string;
    domain?: { name: string; netbios: string; forest: string };
    features: { name: string; displayName: string; state: "Installed" | "Available" }[];
    ous?: { name: string; path: string }[];
    users?: { name: string; ou?: string; enabled: boolean; desc?: string }[];
    groups?: { name: string; scope: string; members: string[] }[];
    dhcpScopes?: { name: string; start: string; end: string; prefix: number; gateway?: string; dns?: string[]; state: string; leases: number }[];
    sites?: { name: string; port: number; state: string; path: string }[];
    firewall?: { profile: string; enabled: boolean; rules: { name: string; enabled: boolean; action: string; direction: string; port?: number }[] };
    rdpEnabled?: boolean;
    pwshMode?: boolean;
    services?: { name: string; displayName: string; status: string; startup: string }[];
  };
  ups?: { batteryPct: number; onBattery: boolean; outlets: Record<string, boolean>; loadWatts: number; runtimeMin: number };
}

export type WorkerToUi =
  | { t: "boot"; nodes: TopoNodeView[]; links: TopoLinkView[]; clock: number }
  | { t: "topo"; nodes: TopoNodeView[]; links: TopoLinkView[]; clock: number }
  | { t: "out"; nodeId: string; text: string; nl: boolean }
  | { t: "clear"; nodeId: string }
  | { t: "clock"; clock: number; paused: boolean; speed: number }
  | { t: "anim"; anims: { id: number; linkId: string; dir: 1 | -1; proto: string; t0: number; dur: number; kind: string; bytes: number }[] }
  | { t: "linkStats"; stats: Record<string, { fps: number; mbps: number; util: number }> }
  | { t: "nodefx"; fx: { id: number; node: string; t0: number; dur: number; kind: string; label?: string }[] }
  | { t: "pingProgress"; reqId: number; from: string; dst: string; sent: number; received: number; done: boolean; lastRttMs?: number }
  | { t: "capture"; records: CaptureRecord[] }
  | { t: "logs"; records: LogRecord[] }
  | { t: "completeResult"; reqId: number; completed?: string; lines?: string[] }
  | { t: "helpResult"; reqId: number; lines: string[] }
  | { t: "linkResult"; reqId: number; ok: boolean; reason?: string; linkId?: string }
  | { t: "tables"; reqId: number; tables: NodeTables | null }
  | { t: "missionsResult"; reqId: number; missions: { id: string; title: string; allPass: boolean; checks: { desc: string; pass: boolean; detail: string }[] }[] }
  | { t: "exportResult"; reqId: number; doc: LabDoc | null }
  | { t: "faultsResult"; reqId: number; applied: string[] }
  | { t: "pathResult"; reqId: number; hops: { node: string; hostname: string; type: string; iface?: string; via?: string; detail?: string[] }[]; complete: boolean; reason?: string }
  | { t: "configsResult"; reqId: number; text: string }
  | { t: "log"; severity: LogRecord["severity"]; text: string; node?: string };
