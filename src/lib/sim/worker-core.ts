/* SA Labs — хост движка: общая логика обработки сообщений для Web Worker
   и для резервного режима на main thread. */
import { Engine } from "./engine";
import { LabDoc } from "./core";
import type { NodeTables, UiToWorker, WorkerToUi } from "../protocol";

export interface EngineHost {
  handle(msg: UiToWorker): void;
  getEngine(): Engine | null;
}

export function createEngineHost(post: (m: WorkerToUi) => void): EngineHost {
  let engine: Engine | null = null;
  let interval: ReturnType<typeof setInterval> | null = null;

  const flush = (): void => {
    if (!engine || engine.checkMode) return;
    if (!engine.paused) {
      engine.advance(40 * engine.speed);
    }
    if (engine.outBuf.length) {
      for (const o of engine.outBuf) {
        if (o.text === "%%CLEAR%%") { post({ t: "clear", nodeId: o.nodeId }); continue; }
        post({ t: "out", nodeId: o.nodeId, text: o.text, nl: o.nl });
      }
      engine.outBuf = [];
    }
    if (engine.anims.length) {
      post({ t: "anim", anims: engine.anims.slice(0, 80) });
      engine.anims = [];
    }
    post({ t: "clock", clock: engine.clock, paused: engine.paused, speed: engine.speed });
    if (engine.topoDirty) {
      engine.topoDirty = false;
      const view = engine.topoView();
      post({ t: "topo", nodes: view.nodes, links: view.links, clock: engine.clock });
    }
    if (engine.capture.length) {
      post({ t: "capture", records: engine.capture });
      engine.capture = [];
    }
    if (engine.logs.length) {
      post({ t: "logs", records: engine.logs });
      engine.logs = [];
    }
  };

  const ensureLoop = (): void => {
    if (interval) return;
    interval = setInterval(flush, 40);
  };

  function collectTables(nodeId: string): NodeTables | null {
    if (!engine) return null;
    const dev = engine.nodes.get(nodeId);
    if (!dev) return null;
    const now = engine.clock;
    return {
      nodeId,
      hostname: dev.cfg.hostname,
      type: dev.type,
      interfaces: dev.portList().map((p) => {
        const peerDev = p.peer ? engine!.nodes.get(p.peer.node) : undefined;
        const peerPort = p.peer ? peerDev?.port(p.peer.port) : undefined;
        return {
          name: p.name,
          mac: p.mac,
          ip: (p as any).ip,
          prefix: (p as any).prefix,
          adminUp: p.adminUp,
          operUp: p.operUp,
          mode: p.mode,
          vlan: p.vlan,
          allowedVlans: p.trunkAllowed instanceof Set ? [...p.trunkAllowed].sort((a, b) => a - b) : p.trunkAllowed === "all" ? [] : undefined,
          description: p.description,
          counters: { ...p.counters },
          stpRole: p.stpRole,
          stpState: p.stpState,
          portfast: p.stpPortfast,
          connected: p.peer && peerPort ? `${peerDev!.cfg.hostname}:${peerPort.name}` : undefined,
        };
      }),
      arp: [...dev.arp.entries()].sort((x, y) => x[0].localeCompare(y[0], undefined, { numeric: true })).map(([ip, e]) => ({
        ip, mac: e.mac, port: e.port,
        age: Math.max(0, Math.round((now - (e.expires - 240_000)) / 1000)),
      })),
      mac: dev.type === "switch-l2"
        ? [...(dev as any).macTable.entries()].map(([k, e]: [string, any]) => ({
            vlan: k.split(":")[0], mac: k.split(":")[1], port: e.port,
          })).sort((x, y) => x.vlan.localeCompare(y.vlan, undefined, { numeric: true }) || x.mac.localeCompare(y.mac))
        : [],
      routes: dev.type === "router"
        ? (dev as any).routes.map((r: any) => ({
            net: r.net, prefix: r.prefix, type: r.type, nextHop: r.nextHop, iface: r.iface, ad: r.ad, metric: r.metric,
          })).sort((a: any, b: any) => b.prefix - a.prefix)
        : [],
      vlans: dev.type === "switch-l2" ? (dev.cfg.vlans || []) : [],
      cliHistory: dev.cli.history.slice(-50),
    };
  }

  const handle = (msg: UiToWorker): void => {
    if (!engine) {
      if (msg.t !== "init") return;
      engine = new Engine(msg.lab);
      const view = engine.topoView();
      post({ t: "boot", nodes: view.nodes, links: view.links, clock: engine.clock });
      ensureLoop();
      flush();
      return;
    }

    switch (msg.t) {
      case "init": {
        engine = new Engine(msg.lab);
        const view = engine.topoView();
        post({ t: "boot", nodes: view.nodes, links: view.links, clock: engine.clock });
        break;
      }
      case "reset": {
        engine.reset();
        const view = engine.topoView();
        post({ t: "topo", nodes: view.nodes, links: view.links, clock: engine.clock });
        post({ t: "capture", records: [] });
        post({ t: "logs", records: [] });
        break;
      }
      case "addNode":
        engine.addNode(msg.id, msg.type, msg.label, { x: msg.x, y: msg.y });
        break;
      case "removeNode":
        engine.removeNode(msg.id);
        break;
      case "moveNode": {
        const dev = engine.nodes.get(msg.id);
        if (dev) (dev as any)._position = { x: msg.x, y: msg.y };
        break;
      }
      case "addLink": {
        const r = engine.addLink(msg.fromNode, msg.fromPort, msg.toNode, msg.toPort);
        post({ t: "linkResult", reqId: msg.reqId, ok: r.ok, reason: r.reason, linkId: r.linkId });
        break;
      }
      case "removeLink":
        engine.removeLink(msg.linkId);
        break;
      case "cli": {
        const dev = engine.nodes.get(msg.nodeId);
        if (!dev) break;
        try {
          const lines = dev.cliExec(msg.line);
          for (const l of lines) {
            if (l === "%%CLEAR%%") post({ t: "clear", nodeId: msg.nodeId });
            else post({ t: "out", nodeId: msg.nodeId, text: l, nl: true });
          }
        } catch (err) {
          post({ t: "out", nodeId: msg.nodeId, text: `% Ошибка выполнения: ${(err as Error).message}`, nl: true });
        }
        // вывести всё, что накопилось во время выполнения команды (шапка ping и т.п.)
        if (!engine.checkMode && engine.outBuf.length) {
          for (const o of engine.outBuf) {
            if (o.text === "%%CLEAR%%") { post({ t: "clear", nodeId: o.nodeId }); continue; }
            post({ t: "out", nodeId: o.nodeId, text: o.text, nl: o.nl });
          }
          engine.outBuf = [];
        }
        const busy = (dev as any).activePing && !(dev as any).activePing.finished;
        if (!busy) post({ t: "out", nodeId: msg.nodeId, text: dev.cliPrompt(), nl: false });
        break;
      }
      case "cliKey": {
        const dev = engine.nodes.get(msg.nodeId);
        if (!dev) break;
        if (msg.key === "ctrlc") {
          const wasBusy = !!(dev as any).activePing && !(dev as any).activePing.finished;
          if (wasBusy) (dev as any).pingStop();
          post({ t: "out", nodeId: msg.nodeId, text: "^C", nl: true });
          if (!wasBusy) post({ t: "out", nodeId: msg.nodeId, text: dev.cliPrompt(), nl: false });
        }
        break;
      }
      case "complete": {
        const dev = engine.nodes.get(msg.nodeId);
        if (!dev) break;
        const r = dev.cliComplete(msg.line);
        post({ t: "completeResult", reqId: msg.reqId, completed: r.completed, lines: r.lines });
        break;
      }
      case "help": {
        const dev = engine.nodes.get(msg.nodeId);
        if (!dev) break;
        post({ t: "helpResult", reqId: msg.reqId, lines: dev.cliHelp(msg.line) });
        break;
      }
      case "speed":
        engine.speed = Math.max(1, Math.min(10, msg.speed));
        break;
      case "pause":
        engine.paused = msg.paused;
        break;
      case "step":
        engine.advance(msg.ms);
        break;
      case "nodeTables":
        post({ t: "tables", reqId: msg.reqId, tables: collectTables(msg.nodeId) });
        break;
      case "missions": {
        post({ t: "missionsResult", reqId: msg.reqId, missions: engine.runMissions() });
        break;
      }
      case "export":
        post({ t: "exportResult", reqId: msg.reqId, doc: engine.exportDoc() });
        break;
    }
    flush();
  };

  return { handle, getEngine: () => engine };
}
