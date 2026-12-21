/* SA Labs — хост движка: общая логика обработки сообщений для Web Worker
   и для резервного режима на main thread. */
import { Engine } from "./engine";
import { GuestCfg, LabDoc } from "./core";
import type { NodeTables, UiToWorker, WorkerToUi } from "../protocol";

export interface EngineHost {
  handle(msg: UiToWorker): void;
  getEngine(): Engine | null;
}

export function createEngineHost(post: (m: WorkerToUi) => void): EngineHost {
  let engine: Engine | null = null;
  let interval: ReturnType<typeof setInterval> | null = null;

  const flush = (): void => {
    try {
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
    // статистика загрузки линков (режим «Трафик») — не чаще 400 мс виртуального времени
    const stats = engine.statsIfDue();
    if (stats) post({ t: "linkStats", stats });
    if (engine.nodeFx.length) {
      post({ t: "nodefx", fx: engine.nodeFx.slice(0, 120) });
      engine.nodeFx = [];
    }
    // прогресс реального ping-инструмента (ПКМ → «Ping отсюда»)
    {
      const pr = engine.pingTool ? engine.pingToolProgress() : engine.pingToolLast;
      if (pr) {
        const last = engine.pingToolLast;
        if (!last || last.sent !== pr.sent || last.received !== pr.received || last.done !== pr.done) {
          post({ t: "pingProgress", reqId: pr.reqId, from: pr.from, dst: pr.dst, sent: pr.sent, received: pr.received, done: pr.done, lastRttMs: pr.lastRttMs });
        }
        engine.pingToolLast = pr.done ? null : pr;
      }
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
    } catch (err) {
      console.error("[sa-labs worker] flush error:", err);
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
    const osCfg = (dev.cfg as any).os;
    const interfaces = dev.portList().map((p) => {
      const peerDev = p.peer ? engine!.nodes.get(p.peer.node) : undefined;
      const peerPort = p.peer ? peerDev?.port(p.peer.port) : undefined;
      const ic = (dev.cfg.interfaces || []).find((x: any) => x.name === p.name);
      const linkInfo = engine!.linkInfoOf(dev.id, p.name);
      return {
        name: p.name,
        mac: p.mac,
        ip: (p as any).ip,
        prefix: (p as any).prefix,
        ip6: (p as any).ip6,
        prefix6: (p as any).prefix6,
        adminUp: p.adminUp,
        operUp: p.operUp,
        mode: p.mode,
        vlan: p.vlan,
        allowedVlans: p.trunkAllowed instanceof Set ? [...p.trunkAllowed].sort((a, b) => a - b) : p.trunkAllowed === "all" ? [] : undefined,
        description: p.description,
        nat: ic?.nat,
        aclIn: ic?.aclIn,
        aclOut: ic?.aclOut,
        connector: p.connector,
        portKind: p.portKind,
        speedMbps: p.maxMbps,
        zone: p.zone,
        cable: linkInfo ? { name: linkInfo.cableName, speedMbps: linkInfo.speedMbps, length: linkInfo.length, peer: linkInfo.peer, peerPort: linkInfo.peerPort } : undefined,
        counters: { ...p.counters },
        stpRole: p.stpRole,
        stpState: p.stpState,
        portfast: p.stpPortfast,
        connected: p.peer && peerPort ? `${peerDev!.cfg.hostname}:${peerPort.name}` : undefined,
      };
    });
    const tables: NodeTables = {
      nodeId,
      hostname: dev.cfg.hostname,
      type: dev.type,
      os: osCfg ? { kind: osCfg.kind, state: osCfg.state, distro: osCfg.distro } : undefined,
      powered: dev.powered,
      guestOf: dev.guestOf ? { parentId: dev.guestOf.parentId, vmid: dev.guestOf.vmid, kind: dev.guestOf.kind } : undefined,
      hardware: { platform: dev.spec.platform, cores: dev.spec.cores, ramMiB: dev.spec.ramMiB, diskGiB: dev.spec.diskGiB },
      interfaces,
      arp: [...dev.arp.entries()].sort((x, y) => x[0].localeCompare(y[0], undefined, { numeric: true })).map(([ip, e]) => ({
        ip, mac: e.mac, port: e.port,
        age: Math.max(0, Math.round((now - (e.expires - 240_000)) / 1000)),
      })),
      mac: (dev.type === "switch-l2" || dev.type === "switch-l3")
        ? [...(dev as any).macTable.entries()].map(([k, e]: [string, any]) => ({
            vlan: k.split(":")[0], mac: k.split(":")[1], port: e.port,
          })).sort((x: any, y: any) => x.vlan.localeCompare(y.vlan, undefined, { numeric: true }) || x.mac.localeCompare(y.mac))
        : [],
      routes: (dev.type === "router" || (dev.type === "switch-l3" && dev.cfg.ipRouting))
        ? (dev as any).routes.map((r: any) => ({
            net: r.net, prefix: r.prefix, type: r.type, nextHop: r.nextHop, iface: r.iface, ad: r.ad, metric: r.metric,
          })).sort((a: any, b: any) => b.prefix - a.prefix)
        : [],
      vlans: (dev.type === "switch-l2" || dev.type === "switch-l3") ? (dev.cfg.vlans || []) : [],
      cliHistory: dev.cli.history.slice(-50),
    };

    // LLDP-соседи (все устройства, говорящие 802.1AB)
    if ((dev as unknown as { lldpNb?: Map<string, { sysName: string; portId: string; sysDesc: string; at: number; expires: number }> }).lldpNb?.size) {
      const now = engine.clock;
      tables.lldp = [...(dev as unknown as { lldpNb: Map<string, { sysName: string; portId: string; sysDesc: string; at: number; expires: number }> }).lldpNb.entries()]
        .filter(([, nb]) => nb.expires > now)
        .map(([port, nb]) => ({
          port,
          sysName: nb.sysName,
          portId: nb.portId,
          sysDesc: nb.sysDesc,
          ageSec: Math.max(0, Math.round((now - nb.at) / 1000)),
          ttlSec: Math.max(0, Math.round((nb.expires - now) / 1000)),
        }))
        .sort((a, b) => a.port.localeCompare(b.port, undefined, { numeric: true }));
    }

    // службы сервера и NAS
    if (dev.type === "server" || dev.type === "nas" || dev.type === "pi") {
      const svc = (dev as any).svcRunning as Set<string>;
      tables.services = ["sshd", "nginx", "named", "dhcpd"].map((u) => ({
        unit: u, running: svc.has(u), desc: ({ sshd: "SSH-сервер", nginx: "веб-сервер HTTP", named: "DNS-сервер bind9", dhcpd: "DHCP-сервер" } as any)[u],
      }));
      const leases = (dev as any).dhcpLeases as Map<string, { ip: string; hostname?: string; expires: number }>;
      if (leases) {
        tables.dhcpLeases = [...leases.values()].filter((l) => l.expires > now).map((l) => ({
          ip: l.ip, mac: "", hostname: l.hostname, expiresMin: Math.max(0, Math.round((l.expires - now) / 60000)),
        }));
      }
    }

    // Windows / Windows Server: роли, домен, AD, DHCP, IIS, файрвол
    {
      const w = (dev.cfg as any).win as import("./core").WinState | undefined;
      const osK = osCfg?.kind;
      if (osK === "windows" && w) {
        const WIN_FEATURE_DISPLAY: Record<string, string> = {
          "AD-Domain-Services": "Active Directory Domain Services",
          "DNS": "DNS Server", "DHCP": "DHCP Server", "Web-Server": "Web Server (IIS)",
          "Web-Mgmt-Console": "IIS Management Console", "File-Services": "File and Storage Services",
          "Print-Server": "Print and Document Services", "Telnet-Client": "Telnet Client",
          "OpenSSH-Server": "OpenSSH Server", "NET-Framework-45-Core": ".NET Framework 4.5",
          "RSAT-AD-Tools": "Remote Server Administration Tools (AD)", "Windows-Defender": "Windows Defender",
        };
        const svc = (dev as any).svcRunning as Set<string>;
        const svcRow = (name: string, display: string, running: boolean): { name: string; displayName: string; status: string; startup: string } => ({
          name, displayName: display, status: running ? "Running" : "Stopped", startup: "Automatic",
        });
        tables.windows = {
          distro: osCfg.distro,
          computerName: w.computerName || dev.cfg.hostname.toUpperCase(),
          workgroup: w.workgroup,
          domain: w.domain,
          features: Object.keys(WIN_FEATURE_DISPLAY).map((k) => ({
            name: k, displayName: WIN_FEATURE_DISPLAY[k], state: w.featureState[k] === "Installed" ? "Installed" : "Available" as "Installed" | "Available",
          })),
          ous: w.ous,
          users: w.users,
          groups: w.groups,
          dhcpScopes: (w.dhcpScopes || []).map((s) => ({
            ...s,
            leases: (dev as any).dhcpLeases ? [...((dev as any).dhcpLeases as Map<string, any>).values()].length : 0,
          })),
          sites: w.sites,
          firewall: w.firewall,
          rdpEnabled: w.rdpEnabled,
          pwshMode: !!(dev as any).pwsh,
          services: [
            svcRow("EventLog", "Windows Event Log", true),
            svcRow("LanmanServer", "Server", true),
            svcRow("Dhcp", "DHCP Client", !!(dev as any).hasDhcpLease),
            ...(w.featureState["DNS"] === "Installed" ? [svcRow("DNS", "DNS Server", svc.has("named"))] : []),
            ...(w.featureState["DHCP"] === "Installed" ? [svcRow("DHCPServer", "DHCP Server", svc.has("dhcpd"))] : []),
            ...(w.featureState["Web-Server"] === "Installed" ? [svcRow("W3SVC", "World Wide Web Publishing Service", svc.has("nginx"))] : []),
            ...(w.featureState["AD-Domain-Services"] === "Installed" ? [svcRow("NTDS", "Active Directory Domain Services", !!w.domain), svcRow("kdc", "Kerberos Key Distribution Center", !!w.domain)] : []),
          ],
        };
      }
    }

    // DHCP-аренды роутера
    if (dev.type === "router") {
      const leases = (dev as any).dhcpLeases as Map<string, { ip: string; mac: string; hostname?: string; expires: number }>;
      if (leases) {
        tables.dhcpLeases = [...leases.values()].filter((l) => l.expires > now).map((l) => ({
          ip: l.ip, mac: l.mac, hostname: l.hostname, expiresMin: Math.max(0, Math.round((l.expires - now) / 60000)),
        }));
      }
      const natTable = (dev as any).natTable as Map<string, any> | undefined;
      if (natTable) {
        tables.natTranslations = [...natTable.values()].filter((e) => e.expires > now).map((e) => ({
          proto: e.proto,
          inside: `${e.insideIp}:${e.insidePort}`,
          outside: `${e.outsideIp}:${e.outsidePort}`,
          dst: `${e.dstIp}:${e.dstPort}`,
          expiresSec: Math.max(0, Math.round((e.expires - now) / 1000)),
          static: e.static,
        }));
      }
      const acls = (dev as any).acls as Map<number, any[]> | undefined;
      if (acls && acls.size) {
        tables.acls = [...acls.entries()].map(([num, rules]) => {
          const applied: string[] = [];
          for (const ic of dev.cfg.interfaces || []) {
            if (ic.aclIn === num) applied.push(`${ic.name} in`);
            if (ic.aclOut === num) applied.push(`${ic.name} out`);
          }
          return {
            num,
            applied: applied.join(", ") || "не применён",
            rules: rules.map((r) => `${r.action} ${r.proto} ${r.src}/${r.srcWc} → ${r.dst}/${r.dstWc}${r.eqPort != null ? ` eq ${r.eqPort}` : ""}`),
          };
        }).sort((a, b) => a.num - b.num);
      }
    }

    // OSPF (роутер и switch-l3)
    const ospf = (dev as any).ospf as {
      active: boolean; pid: number; routerId: string;
      neighborRows(): { routerId: string; ip: string; iface: string; state: string }[];
      lsdb: Map<string, unknown>; networks: unknown[];
    } | undefined;
    if (ospf?.active) {
      tables.ospf = {
        pid: ospf.pid,
        routerId: ospf.routerId,
        neighbors: ospf.neighborRows().map((n) => ({ routerId: n.routerId, ip: n.ip, iface: n.iface, state: n.state })),
        lsas: ospf.lsdb.size,
        networks: ospf.networks.length,
        areas: new Set((ospf.networks as { area: number }[]).map((n) => n.area)).size,
      };
    }

    // Proxmox: гости, снимки, бэкапы и хранилища
    if (dev.type === "proxmox") {
      const guests = (dev.cfg.guests || []) as GuestCfg[];
      const used = 12 + guests.reduce((s, g) => s + g.diskGiB, 0) + ((dev as any).backups || []).reduce((s: number, b: any) => s + b.sizeGiB, 0);
      tables.proxmox = {
        version: "pve-manager/8.2.4",
        usage: (dev as unknown as { usage?: () => { ramUsedMiB: number; coresUsed: number; diskUsedGiB: number; ramTotalMiB: number; coresTotal: number; diskTotalGiB: number } }).usage?.(),
        guests: guests.map((g) => ({
          vmid: g.vmid, kind: g.kind, name: g.name, state: g.state, osKind: g.osKind, distro: g.distro,
          cores: g.cores, ramMiB: g.ramMiB, diskGiB: g.diskGiB, bridge: g.bridge, vlan: g.vlan,
          ipCfg: g.ipCfg ? { ip: g.ipCfg.ip, prefix: g.ipCfg.prefix, gateway: g.ipCfg.gateway } : undefined,
          snapshots: g.snapshots,
        })),
        storage: [
          { name: "local", type: "dir", totalGiB: dev.spec.diskGiB, usedGiB: Math.min(used, dev.spec.diskGiB) },
          { name: "local-lvm", type: "lvmthin", totalGiB: dev.spec.diskGiB, usedGiB: Math.min(used, dev.spec.diskGiB) },
        ],
        backups: (dev as any).backups || [],
      };
    }

    // ИБП: батарея/розетки для веб-морды
    if (dev.type === "ups") {
      const upsDev = dev as unknown as {
        state: () => { batteryPct: number; onBattery: boolean; outlets: Record<string, boolean> };
        loadWatts: () => number;
        runtimeMinutes: () => number;
      };
      if (typeof upsDev.state === "function") {
        (tables as unknown as Record<string, unknown>).ups = {
          ...upsDev.state(),
          loadWatts: upsDev.loadWatts(),
          runtimeMin: upsDev.runtimeMinutes(),
        };
      }
    }

    return tables;
  }

  const handle = (msg: UiToWorker): void => {
    try {
    handleMessage(msg);
    } catch (err) {
      console.error("[sa-labs worker] message error:", err);
    }
  };

  const handleMessage = (msg: UiToWorker): void => {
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
        engine.addNode(msg.id, msg.type, msg.label, { x: msg.x, y: msg.y }, msg.os);
        break;
      case "rename":
        engine.renameNode(msg.id, msg.hostname);
        break;
      case "removeNode":
        engine.removeNode(msg.id);
        break;
      case "moveNode": {
        const dev = engine.nodes.get(msg.id);
        if (dev) (dev as any)._position = { x: msg.x, y: msg.y };
        break;
      }
      case "setNodeSite":
        engine.setNodeSite(msg.id, msg.site);
        break;
      case "labSites":
        engine.setLabSites(msg.sites);
        break;
      case "addLink": {
        const r = engine.addLink(msg.fromNode, msg.fromPort, msg.toNode, msg.toPort, msg.cable || "utp-cat5e", msg.lengthM);
        post({ t: "linkResult", reqId: msg.reqId, ok: r.ok, reason: r.reason, linkId: r.linkId });
        break;
      }
      case "relengthLink": {
        const r = engine.reLengthLink(msg.linkId);
        post({ t: "linkResult", reqId: msg.reqId, ok: r.ok, reason: r.reason });
        break;
      }
      case "removeLink":
        engine.removeLink(msg.linkId);
        break;
      case "cli": {
        const dev = engine.nodes.get(msg.nodeId);
        if (!dev) break;
        try {
          /* поддержка цепочек «cmd1 && cmd2» (как в подсказках миссий): части
             выполняются последовательно в одной CLI-сессии */
          const parts = msg.line.split("&&").map((s) => s.trim()).filter(Boolean);
          const lines = parts.length > 1 ? parts.flatMap((p) => dev.cliExec(p)) : dev.cliExec(msg.line);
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
          const hadTcpdump = !!(dev as any).tcpdumpState;
          if (wasBusy) (dev as any).pingStop();
          else if (hadTcpdump) (dev as any).tcpdumpStop();
          post({ t: "out", nodeId: msg.nodeId, text: "^C", nl: true });
          if (!wasBusy && !hadTcpdump) post({ t: "out", nodeId: msg.nodeId, text: dev.cliPrompt(), nl: false });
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
      case "installOs":
        engine.installOs(msg.nodeId, msg.distro);
        break;
      case "power": {
        const dev = engine.nodes.get(msg.nodeId);
        if (dev) dev.setPower(msg.on);
        break;
      }
      case "addGuest":
        engine.addGuest(msg.parentId, msg.guest);
        break;
      case "removeGuest":
        engine.removeGuest(msg.parentId, msg.vmid);
        break;
      case "guestState":
        engine.setGuestState(msg.parentId, msg.vmid, msg.state);
        break;
      case "guestSnapshot": {
        const ok = engine.guestSnapshot(msg.parentId, msg.vmid, msg.name);
        if (!ok) {
          const dev = engine.nodes.get(msg.parentId);
          if (dev) engine.pushOut(msg.parentId, `qm: снимок «${msg.name}» уже существует или гость не найден`);
        }
        break;
      }
      case "guestRollback": {
        const r = engine.guestRollback(msg.parentId, msg.vmid, msg.name);
        if (!r.ok && r.reason) engine.pushOut(msg.parentId, `qm: ${r.reason}`);
        post({ t: "linkResult", reqId: msg.reqId, ok: r.ok, reason: r.reason });
        break;
      }
      case "guestUpdate": {
        const r = engine.updateGuest(msg.parentId, msg.vmid, msg.patch);
        if (!r.ok && r.reason) engine.pushOut(msg.parentId, `pve: ${r.reason}`);
        post({ t: "linkResult", reqId: msg.reqId, ok: r.ok, reason: r.reason });
        break;
      }
      case "guestSnapRemove":
        engine.guestSnapRemove(msg.parentId, msg.vmid, msg.name);
        break;
      case "pveMgmt":
        engine.pveSetMgmt(msg.parentId, msg);
        break;
      case "hwSet": {
        const r = engine.hwUpgrade(msg.nodeId, msg.patch);
        if (!r.ok && r.reason) engine.pushOut(msg.nodeId, `железо: ${r.reason}`);
        post({ t: "linkResult", reqId: msg.reqId, ok: r.ok, reason: r.reason });
        break;
      }
      case "wifiConnect": {
        const r = engine.wifiAssociate(msg.nodeId, msg.apId, msg.password);
        if (!r.ok && r.reason) engine.pushOut(msg.nodeId, `nmcli: ${r.reason}`);
        break;
      }
      case "wifiDisconnect": {
        engine.wifiDisassociate(msg.nodeId);
        break;
      }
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
      case "faults": {
        const r = engine.injectFaults(msg.count || 1);
        post({ t: "faultsResult", reqId: msg.reqId, applied: r.applied });
        break;
      }
      case "path": {
        const r = engine.findPath(msg.from, msg.dst);
        post({ t: "pathResult", reqId: msg.reqId, hops: r.hops, complete: r.complete, reason: r.reason });
        break;
      }
      case "pingTool": {
        // реальный асинхронный ping: кадры ходят по сети с анимациями,
        // вывод печатается в терминал источника, прогресс — в pingProgress
        const started = engine.startPingTool(msg.reqId, msg.from, msg.dst, msg.count || 4);
        if (!started || !engine.pingTool) {
          const dev = engine.nodes.get(msg.from);
          if (!started && dev && !["pc", "laptop", "phone", "server", "pi", "nas", "router", "switch-l3", "mikrotik", "firewall", "cloud", "proxmox"].includes(dev.type)) {
            engine.pushOut(msg.from, `% Устройство ${dev.cfg.hostname} (${dev.type}) не умеет отправлять ping — доступно только L3-устройствам и хостам с ОС`);
          }
          post({ t: "pingProgress", reqId: msg.reqId, from: msg.from, dst: msg.dst, sent: 0, received: 0, done: true });
        }
        break;
      }
      case "exportConfigs": {
        post({ t: "configsResult", reqId: msg.reqId, text: engine.exportConfigs() });
        break;
      }
    }
    flush();
  };

  return { handle, getEngine: () => engine };
}
