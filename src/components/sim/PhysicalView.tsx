/* SA Labs — PhysicalView: физическая топология (физический рабочий стол в духе Cisco Packet Tracer).
   Полностью отличный от логического канваса вид: навигация по локациям
   мир → город/территория → здание → помещение → стойка → передняя панель устройства.
   Логический канвас остаётся в TopologyCanvas; здесь — «объектовый» взгляд на сеть:
   где физически стоит железо, в какой стойке, какие кабели входят в порты. */
"use client";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSim, sendRaw } from "@/lib/store";
import { deviceIcon, ConnectorGlyph } from "./icons";
import { SiteCfg, TopoNodeView, TopoLinkView, siteKindLabel } from "@/lib/sim/core";
import { cableShort, CONNECTOR_LABEL } from "@/lib/sim/hardware";

/* ---------- высота устройства в стойке (U) ---------- */
const RACK_U: Record<string, number> = {
  "switch-l2": 1, "switch-l3": 1, router: 1, firewall: 1, mikrotik: 1, pdu: 1,
  server: 2, proxmox: 2, nas: 1,
};
const U_H = 30;            // высота одного U в px на чертеже
const RACK_W = 340;        // ширина стойки на чертеже

const rackUOf = (type: string): number => RACK_U[type] ?? 0;
const isRackDevice = (type: string): boolean => (RACK_U[type] ?? 0) > 0;

const TYPE_RU: Record<string, string> = {
  pc: "ПК", server: "сервер", laptop: "ноутбук", phone: "телефон",
  "switch-l2": "коммутатор", "switch-l3": "коммутатор L3", router: "роутер",
  firewall: "файрвол", proxmox: "Proxmox VE", pdu: "PDU", printer: "принтер",
  ap: "точка доступа", cloud: "облако ISP", nas: "NAS", camera: "IP-камера",
  mikrotik: "MikroTik hEX",
};

/* ---------- пиктограмма площадки ---------- */
function SiteGlyph({ kind, w = 64 }: { kind?: string; w?: number }) {
  const h = w * 0.72;
  const ink = "var(--pv-ink)";
  const acc = "var(--accent)";
  const soft = "var(--pv-ink-faint)";
  const body = "var(--panel-2)";
  return (
    <svg width={w} height={h} viewBox="0 0 64 46" fill="none" aria-hidden>
      {(kind === "isp" || kind === "pop") && (
        <g stroke={ink} strokeWidth="1.5">
          <rect x="8" y="16" width="26" height="26" fill={body} />
          <path d="M21 16V4" />
          <path d="M15 10a6 6 0 0 1 12 0" stroke={acc} />
          <path d="M17 13a4 4 0 0 1 8 0" stroke={acc} />
          <rect x="12" y="21" width="5" height="4" fill={acc} stroke="none" />
          <rect x="19" y="21" width="5" height="4" fill={soft} stroke="none" />
          <rect x="26" y="21" width="4" height="4" fill={soft} stroke="none" />
          <path d="M34 42h22" />
        </g>
      )}
      {kind === "dc" && (
        <g stroke={ink} strokeWidth="1.5">
          <rect x="10" y="8" width="44" height="34" fill={body} />
          <path d="M10 14h44" stroke={acc} />
          {[20, 26, 32].map((y) => (
            <g key={y}>
              <rect x="14" y={y} width="14" height="3.4" fill={soft} stroke="none" />
              <circle cx="50" cy={y + 1.7} r="1.3" fill={acc} stroke="none" />
            </g>
          ))}
          <path d="M32 20v16" />
        </g>
      )}
      {kind === "city" && (
        <g stroke={ink} strokeWidth="1.5">
          <rect x="8" y="20" width="14" height="22" fill={body} />
          <rect x="25" y="10" width="14" height="32" fill={body} />
          <rect x="42" y="24" width="14" height="18" fill={body} />
          <path d="M32 10V4M28 4h8" stroke={acc} />
          <path d="M11 26h8M28 16h8M45 30h8" stroke={soft} />
        </g>
      )}
      {kind === "house" && (
        <g stroke={ink} strokeWidth="1.5">
          <path d="M10 24 32 8l22 16" />
          <rect x="14" y="24" width="36" height="18" fill={body} />
          <rect x="27" y="30" width="10" height="12" fill={acc} stroke="none" opacity="0.55" />
          <rect x="18" y="28" width="7" height="6" fill={soft} stroke="none" />
          <rect x="39" y="28" width="7" height="6" fill={soft} stroke="none" />
        </g>
      )}
      {kind === "flat" && (
        <g stroke={ink} strokeWidth="1.5">
          <rect x="14" y="12" width="36" height="30" fill={body} />
          <path d="M14 20h36" />
          <rect x="20" y="24" width="9" height="7" fill={soft} stroke="none" />
          <rect x="35" y="24" width="9" height="7" fill={acc} stroke="none" opacity="0.55" />
          <rect x="28" y="33" width="8" height="9" fill={acc} stroke="none" opacity="0.4" />
        </g>
      )}
      {kind === "office" && (
        <g stroke={ink} strokeWidth="1.5">
          <rect x="12" y="8" width="40" height="34" fill={body} />
          {[14, 22, 30].map((y) => (
            <g key={y}>
              <rect x="17" y={y} width="8" height="6" fill={soft} stroke="none" />
              <rect x="29" y={y} width="8" height="6" fill={soft} stroke="none" />
              <rect x="41" y={y} width="8" height="6" fill={acc} stroke="none" opacity="0.45" />
            </g>
          ))}
        </g>
      )}
      {!kind && (
        <g stroke={ink} strokeWidth="1.5">
          <rect x="12" y="14" width="40" height="28" fill={body} />
          <path d="M12 22h40" stroke={acc} />
        </g>
      )}
    </svg>
  );
}

/* ---------- LED точки ---------- */
function Led({ state, size = 7 }: { state: "up" | "warn" | "off" | "down"; size?: number }) {
  return <span className={`pv-led led-${state}`} style={{ width: size, height: size }} />;
}

function portLed(p: { operUp?: boolean; connected?: string | boolean; adminUp?: boolean }): "up" | "warn" | "off" | "down" {
  if (p.operUp) return "up";
  if (p.connected) return "warn";
  if (p.adminUp === false) return "down";
  return "off";
}

/* цвета кадров — та же палитра, что в легенде канваса */
const PKT_COLORS: Record<string, string> = {
  arp: "#DD7A1C", dhcp: "#2E7DD1", dns: "#8430CE", http: "#148A50", tcp: "#2E7DD1",
  "icmp-echo": "#DD7A1C", "icmp-reply": "#148A50", "icmp-err": "#E2453C", drop: "#E2453C",
};
const PKT_TITLES: Record<string, string> = {
  arp: "ARP", dhcp: "DHCP", dns: "DNS", http: "HTTP", tcp: "TCP",
  "icmp-echo": "ICMP echo (ping)", "icmp-reply": "ICMP reply (ответ)", "icmp-err": "ICMP ошибка", drop: "кадр отброшен",
};
const qAt = (p1: { x: number; y: number }, c: { x: number; y: number }, p2: { x: number; y: number }, t: number) => ({
  x: (1 - t) ** 2 * p1.x + 2 * (1 - t) * t * c.x + t * t * p2.x,
  y: (1 - t) ** 2 * p1.y + 2 * (1 - t) * t * c.y + t * t * p2.y,
});

export default function PhysicalView() {
  const nodes = useSim((s) => s.nodes);
  const links = useSim((s) => s.links);
  const sites = useSim((s) => s.sites);
  const anims = useSim((s) => s.anims);
  const animsOn = useSim((s) => s.settings.anims);
  const selectNode = useSim((s) => s.selectNode);
  const selectedNodeId = useSim((s) => s.selectedNodeId);
  const openContextMenu = useSim((s) => s.openContextMenu);
  const openDeviceWindow = useSim((s) => s.openDeviceWindow);
  const openTerminal = useSim((s) => s.openTerminal);
  const openWebUi = useSim((s) => s.openWebUi);
  const assignNodeSite = useSim((s) => s.assignNodeSite);
  const siteAdd = useSim((s) => s.siteAdd);
  const commitSites = useSim((s) => s.commitSites);
  const guestState = useSim((s) => s.guestState);
  const toast = useSim((s) => s.toast);
  const estClock = useSim((s) => s.estClock);
  const nowV = estClock();

  /* тикер перерисовки: нужен только когда по сети идут кадры (как в TopologyCanvas) */
  const [, setTick] = useState(0);
  const tickRef = useRef(0);
  useEffect(() => {
    let raf = 0;
    let last = 0;
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      if (t - last <= 50) return;
      last = t;
      const st = useSim.getState();
      if (st.settings.anims && st.anims.length > 0) setTick((x) => x + 1);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  void tickRef;

  /* навигация: текущая площадка и устройство */
  const [siteId, setSiteId] = useState<string | null>(null);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  /* «несём» устройство: клик по устройству в лотке → клик по площадке = разместить */
  const [carry, setCarry] = useState<string | null>(null);
  /* выбранный порт на панели устройства */
  const [portName, setPortName] = useState<string | null>(null);
  /* раскрытые ветки дерева */
  const [openTree, setOpenTree] = useState<Record<string, boolean>>({});

  const visibleNodes = useMemo(() => nodes.filter((n) => !n.guestOf), [nodes]);

  /* ---- защита от исчезнувших объектов ---- */
  const site = sites.find((s) => s.id === siteId) || null;
  const device = visibleNodes.find((n) => n.id === deviceId) || null;
  useEffect(() => {
    if (siteId && !site) setSiteId(null);
    if (deviceId && !device) { setDeviceId(null); setPortName(null); }
  }, [siteId, deviceId, site, device]);

  /* Esc — отменить перенос устройства */
  useEffect(() => {
    if (!carry) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setCarry(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [carry]);

  /* ---- данные иерархии ---- */
  /* корневые площадки не имеют parent (undefined) — нормализуем к null */
  const kidsOf = useCallback((id: string | undefined | null) => sites.filter((s) => (s.parent ?? null) === (id ?? null)), [sites]);
  const topSites = useMemo(() => kidsOf(null), [kidsOf]);
  const loose = useMemo(() => visibleNodes.filter((n) => !n.site), [visibleNodes]);

  const chainOf = useCallback((id: string): SiteCfg[] => {
    const out: SiteCfg[] = [];
    let cur = sites.find((s) => s.id === id);
    let guard = 0;
    while (cur && guard++ < 24) {
      const c = cur;
      out.unshift(c);
      cur = c.parent ? sites.find((s) => s.id === c.parent) : undefined;
    }
    return out;
  }, [sites]);

  const devicesOf = useCallback((id: string) => visibleNodes.filter((n) => n.site === id), [visibleNodes]);
  const subtreeDevices = useCallback((id: string): TopoNodeView[] => {
    const out = [...devicesOf(id)];
    for (const k of kidsOf(id)) out.push(...subtreeDevices(k.id));
    return out;
  }, [devicesOf, kidsOf]);

  /* цепочка площадок для breadcrumb */
  const chain = site ? chainOf(site.id) : [];

  const gotoSite = (id: string | null) => { setSiteId(id); setDeviceId(null); setPortName(null); };

  /* открытие локации раскрывает её ветку в дереве (эффект по изменению выбора) */
  useEffect(() => {
    if (!siteId) return;
    setOpenTree((o) => (o[siteId] ? o : { ...o, [siteId]: true }));
  }, [siteId]);
  const gotoDevice = (id: string) => {
    const n = visibleNodes.find((x) => x.id === id);
    if (!n) return;
    setDeviceId(id);
    setPortName(null);
    if (n.site) setOpenTree((o) => ({ ...o, [n.site!]: true }));
    selectNode(id);
  };

  const placeHere = (targetSiteId: string) => {
    if (!carry) return;
    const n = visibleNodes.find((x) => x.id === carry);
    assignNodeSite(carry, targetSiteId);
    if (n) toast(`${n.hostname}: установлено в «${sites.find((s) => s.id === targetSiteId)?.name || targetSiteId}»`, "success");
    setCarry(null);
  };

  /* ---- шаблоны инфраструктуры для пустого мира ---- */
  const templateProvider = () => {
    const city: SiteCfg = { id: "tpl-city", name: "Город", kind: "city", x: 420, y: 210 };
    const house: SiteCfg = { id: "tpl-house", name: "Жилой дом", kind: "house", x: 700, y: 330, parent: city.id };
    const flat: SiteCfg = { id: "tpl-flat", name: "Квартира 42", kind: "flat", x: 700, y: 470, parent: house.id };
    const isp: SiteCfg = { id: "tpl-isp", name: "Провайдер: магистраль", kind: "isp", x: 120, y: 120 };
    const dc: SiteCfg = { id: "tpl-dc", name: "Дата-центр", kind: "dc", x: 250, y: 210, parent: isp.id };
    const pop: SiteCfg = { id: "tpl-pop", name: "Узел агрегации", kind: "pop", x: 330, y: 330, parent: isp.id };
    commitSites([isp, dc, pop, city, house, flat]);
    toast("Создана иерархия провайдера: магистраль → ЦОД → узел → город → дом → квартира", "success");
    gotoSite(null);
  };
  const templateOffice = () => {
    const office: SiteCfg = { id: "tpl-office", name: "Офис", kind: "office", x: 380, y: 200 };
    const srv: SiteCfg = { id: "tpl-srv", name: "Серверная", kind: "dc", x: 620, y: 300, parent: office.id };
    const closet: SiteCfg = { id: "tpl-closet", name: "Монтажный шкаф", kind: "pop", x: 380, y: 400, parent: office.id };
    commitSites([office, srv, closet]);
    toast("Создан офис: серверная и монтажный шкаф", "success");
    gotoSite(null);
  };

  /* ---- кабельные трассы площадки ---- */
  const tracesOfSite = useCallback((id: string): { link: TopoLinkView; a: TopoNodeView | undefined; b: TopoNodeView | undefined }[] => {
    const ids = new Set(subtreeDevices(id).map((n) => n.id));
    return links
      .filter((l) => ids.has(l.fromNode) || ids.has(l.toNode))
      .map((l) => ({ link: l, a: visibleNodes.find((n) => n.id === l.fromNode), b: visibleNodes.find((n) => n.id === l.toNode) }));
  }, [links, subtreeDevices, visibleNodes]);

  /* соединение порта устройства */
  const linkOfPort = (nodeId: string, port: string): TopoLinkView | undefined =>
    links.find((l) => (l.fromNode === nodeId && l.fromPort === port) || (l.toNode === nodeId && l.toPort === port));

  /* живая активность линка: цвет последнего кадра за последние ~1.5 с (LED, трассы) */
  const activityColorOf = (linkId: string): string | null => {
    if (!animsOn) return null;
    let color: string | null = null;
    for (const an of anims) {
      if (an.linkId !== linkId) continue;
      if (nowV - an.t0 > Math.max(500, an.dur) + 1100) continue;
      color = PKT_COLORS[an.kind] || "#DD7A1C";
    }
    return color;
  };

  /* физические порты устройства */
  const physPorts = device
    ? device.ports.filter((p) => p.connector !== "virtual" && !p.name.startsWith("tap") && !p.name.startsWith("vmbr"))
    : [];

  /* ================================================================
     РЕНДЕР
  ================================================================ */

  const crumb = (label: string, onClick?: () => void, current = false, key?: string) => (
    <button key={key} className={`pv-crumb ${current ? "cur" : ""}`} onClick={onClick} disabled={current}>
      {label}
    </button>
  );

  /* ---- карточка площадки (мир / здание) ---- */
  const siteCard = (s: SiteCfg, mode: "world" | "inside") => {
    const members = subtreeDevices(s.id);
    const direct = devicesOf(s.id).length;
    const kids = kidsOf(s.id).length;
    return (
      <button
        key={s.id}
        className={`pv-site-card ${carry ? "drop-ok" : ""}`}
        onClick={() => { if (carry) placeHere(s.id); else gotoSite(s.id); }}
        onContextMenu={(e) => { e.preventDefault(); openContextMenu(e.clientX, e.clientY, "site", s.id); }}
        title={carry ? `Отпустить устройство здесь: ${s.name}` : `Открыть «${s.name}» · двойной смысл: правый клик — меню`}
      >
        <span className="pv-site-glyph"><SiteGlyph kind={s.kind} w={62} /></span>
        <span className="pv-site-body">
          <b>{s.name}</b>
          <small>{siteKindLabel(s.kind)}{s.address ? ` · ${s.address}` : ""}</small>
          <span className="pv-site-meta">
            {kids > 0 && <em>{kids} вложенных</em>}
            {direct > 0 && <em>{direct} здесь</em>}
            <em>{members.length} устройств</em>
          </span>
        </span>
        {carry && <span className="pv-drop-hint">поставить сюда</span>}
      </button>
    );
  };

  /* ---- карточка устройства (лоток / полка / стойка-список) ---- */
  const deviceCard = (n: TopoNodeView, opts?: { inTray?: boolean }) => {
    const sel = selectedNodeId === n.id;
    const carrying = carry === n.id;
    return (
      <button
        key={n.id}
        className={`pv-dev-card ${sel ? "sel" : ""} ${carrying ? "carry" : ""} ${!n.powered ? "off" : ""} ${opts?.inTray ? "tray" : ""}`}
        onClick={(e) => {
          e.stopPropagation();
          if (opts?.inTray) { setCarry(carry === n.id ? null : n.id); if (carry !== n.id) selectNode(n.id); }
          else gotoDevice(n.id);
        }}
        onDoubleClick={(e) => { e.stopPropagation(); openDeviceWindow(n.id); }}
        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); selectNode(n.id); openContextMenu(e.clientX, e.clientY, "node", n.id); }}
        title={opts?.inTray
          ? `Клик — взять устройство, затем клик по площадке: установить. Правый клик — меню.`
          : `${n.hostname} · ${TYPE_RU[n.type] || n.type} · клик — панель, правый клик — меню`}
      >
        <span className="pv-dev-ico">{deviceIcon(n.type, 30)}</span>
        <span className="pv-dev-name">{n.hostname}</span>
        <small>{TYPE_RU[n.type] || n.type}</small>
        <Led state={!n.powered ? "off" : n.ports.some((p) => p.operUp) ? "up" : n.ports.some((p) => p.connected) ? "warn" : "off"} />
        {carrying && <span className="pv-carry-tag">несёте — кликните площадку</span>}
      </button>
    );
  };

  /* ---- чертёж стойки (вид помещения) ---- */
  const rackDrawing = (devices: TopoNodeView[]) => {
    const rack = devices.filter((n) => isRackDevice(n.type));
    // PDU традиционно внизу стойки, остальное — в порядке размещения
    const ordered = [...rack.filter((n) => n.type === "pdu"), ...rack.filter((n) => n.type !== "pdu")];
    const usedU = ordered.reduce((s, n) => s + rackUOf(n.type), 0);
    const emptyU = Math.max(2, Math.min(10, 12 - usedU));
    const totalH = (usedU + emptyU) * U_H + 44;
    let y = 30;
    return (
      <svg className="pv-rack-svg" viewBox={`0 0 ${RACK_W} ${totalH}`} role="img" aria-label="Стойка">
        {/* корпус */}
        <rect x="6" y="6" width={RACK_W - 12} height={totalH - 12} className="rack-frame" />
        {/* направляющие с делениями U */}
        <g className="rack-rails">
          <line x1="30" y1="14" x2="30" y2={totalH - 14} />
          <line x1={RACK_W - 30} y1="14" x2={RACK_W - 30} y2={totalH - 14} />
          {Array.from({ length: Math.floor((totalH - 28) / U_H) }, (_, i) => {
            const yy = 14 + i * U_H;
            return (
              <g key={i}>
                <line x1="26" y1={yy} x2="34" y2={yy} />
                <line x1={RACK_W - 34} y1={yy} x2={RACK_W - 26} y2={yy} />
              </g>
            );
          })}
        </g>
        <text x={RACK_W / 2} y="22" textAnchor="middle" className="rack-title">
          стойка · {usedU}U занято
        </text>
        {/* устройства */}
        {ordered.map((n) => {
          const u = rackUOf(n.type);
          const h = u * U_H - 3;
          const sel = selectedNodeId === n.id;
          const g = (
            <g
              key={n.id}
              transform={`translate(34, ${y})`}
              className={`rack-unit ${sel ? "sel" : ""} ${!n.powered ? "off" : ""}`}
              style={{ cursor: "pointer" }}
              onClick={(e) => { e.stopPropagation(); gotoDevice(n.id); }}
              onDoubleClick={(e) => { e.stopPropagation(); openDeviceWindow(n.id); }}
              onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); selectNode(n.id); openContextMenu(e.clientX, e.clientY, "node", n.id); }}
            >
              <rect width={RACK_W - 68} height={h} className="unit-plate" />
              {/* уши в стойку */}
              <path d={`M0 0v${h}M${RACK_W - 68} 0v${h}`} className="unit-ears" />
              <circle cx="7" cy={h / 2} r="2" className="unit-screw" />
              <circle cx={RACK_W - 75} cy={h / 2} r="2" className="unit-screw" />
              {/* фирменная полоса + имя */}
              <rect x="10" y="4" width="3" height={h - 8} className="unit-strip" />
              <text x="20" y={h / 2 - 1} className="unit-name">{n.hostname}</text>
              <text x="20" y={h / 2 + 10} className="unit-type">{TYPE_RU[n.type] || n.type}</text>
              {/* LED-полоска портов справа */}
              <g transform={`translate(${RACK_W - 160}, 0)`}>
                {n.ports.filter((p) => p.connector && p.connector !== "virtual" && !p.name.startsWith("tap") && !p.name.startsWith("vmbr")).slice(0, 12).map((p, i) => (
                  <rect key={i} x={i * 10} y={h / 2 - 3} width="6.5" height="6" rx="1"
                    className={`unit-led led-${portLed(p)} ${!n.powered ? "dim" : ""}`} />
                ))}
              </g>
            </g>
          );
          y += u * U_H;
          return g;
        })}
        {/* свободные U */}
        {Array.from({ length: emptyU }, (_, i) => (
          <rect key={`e${i}`} x="34" y={y + i * U_H} width={RACK_W - 68} height={U_H - 3} className="unit-empty" />
        ))}
      </svg>
    );
  };

  /* ---- карта мира ---- */
  const worldStage = () => {
    if (!topSites.length) {
      return (
        <div className="pv-empty">
          <div className="pv-empty-ico"><SiteGlyph kind="city" w={110} /></div>
          <h3>Физический мир пуст</h3>
          <p>
            Постройте инфраструктуру как в жизни: магистраль оператора → дата-центр → узлы агрегации →
            города → дома → квартиры, либо офис с серверной и монтажным шкафом.
            Затем берите устройства из лотка и ставьте их в стойки.
          </p>
          <div className="pv-empty-actions">
            <button className="btn primary" onClick={templateProvider}>Шаблон: провайдер → квартира</button>
            <button className="btn" onClick={templateOffice}>Шаблон: офис с серверной</button>
            <button className="btn ghost" onClick={() => siteAdd("city")}>+ Своя площадка</button>
          </div>
          {loose.length > 0 && (
            <div className="pv-loose-note">
              {loose.length} устройств пока вне площадок — создайте локации и разместите их.
            </div>
          )}
        </div>
      );
    }
    /* нормализация координат площадок в viewBox карты */
    const all = topSites;
    const xs = all.map((s) => s.x), ys = all.map((s) => s.y);
    const minX = Math.min(...xs) - 160, maxX = Math.max(...xs) + 320;
    const minY = Math.min(...ys) - 130, maxY = Math.max(...ys) + 260;
    const VW = Math.max(920, maxX - minX), VH = Math.max(520, maxY - minY);
    const px = (x: number) => ((x - minX) / (maxX - minX)) * (VW - 220) + 110;
    const py = (y: number) => ((y - minY) / (maxY - minY)) * (VH - 170) + 85;
    /* межплощадочные магистрали: от корневой площадки каждого конца */
    const topOfNode = (nid: string): SiteCfg | undefined => {
      const n = visibleNodes.find((x) => x.id === nid);
      if (!n?.site) return undefined;
      const ch = chainOf(n.site);
      return ch[0];
    };
    const pairs = new Map<string, { a: SiteCfg; b: SiteCfg; up: boolean; n: number; links: TopoLinkView[] }>();
    for (const l of links) {
      const sa = topOfNode(l.fromNode), sb = topOfNode(l.toNode);
      if (!sa || !sb || sa.id === sb.id) continue;
      const key = sa.id < sb.id ? `${sa.id}|${sb.id}` : `${sb.id}|${sa.id}`;
      const e = pairs.get(key);
      if (e) { e.n++; e.up = e.up || l.up; e.links.push(l); } else pairs.set(key, { a: sa, b: sb, up: l.up, n: 1, links: [l] });
    }
    return (
      <div className="pv-world">
        <svg className="pv-map" viewBox={`0 0 ${VW} ${VH}`} preserveAspectRatio="xMidYMid meet">
          {/* подложка: рельеф, дороги */}
          <rect x="0" y="0" width={VW} height={VH} className="map-paper" />
          <g className="map-deco">
            {Array.from({ length: Math.ceil(VH / 56) }, (_, i) => (
              <line key={`h${i}`} x1="0" y1={40 + i * 56} x2={VW} y2={40 + i * 56} />
            ))}
            {Array.from({ length: Math.ceil(VW / 72) }, (_, i) => (
              <line key={`v${i}`} x1={44 + i * 72} y1="0" x2={44 + i * 72} y2={VH} />
            ))}
          </g>
          {/* магистрали между площадками */}
          {[...pairs.values()].map(({ a, b, up, n, links: ls }, i) => {
            const x1 = px(a.x) + 40, y1 = py(a.y) + 20, x2 = px(b.x) + 40, y2 = py(b.y) + 20;
            const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
            const dist = Math.hypot(x2 - x1, y2 - y1);
            const bow = Math.min(70, dist * 0.12);
            const nx = -(y2 - y1) / (dist || 1), ny = (x2 - x1) / (dist || 1);
            const cx = mx + nx * bow, cy = my + ny * bow;
            const dots: { key: string; x: number; y: number; color: string }[] = [];
            if (animsOn) {
              for (const l of ls) {
                const aSide = topOfNode(l.fromNode)?.id === a.id;
                for (const an of anims) {
                  if (an.linkId !== l.id) continue;
                  const raw = (nowV - an.t0) / Math.max(1, an.dur);
                  if (raw < 0 || raw > 1) continue;
                  const fwdAB = (aSide && an.dir === 1) || (!aSide && an.dir === -1);
                  const p = qAt({ x: x1, y: y1 }, { x: cx, y: cy }, { x: x2, y: y2 }, fwdAB ? raw : 1 - raw);
                  dots.push({ key: `${an.id}`, x: p.x, y: p.y, color: PKT_COLORS[an.kind] || "#DD7A1C" });
                }
              }
            }
            return (
              <g key={i} className={`map-trunk ${up ? "up" : "down"}`}>
                <path d={`M${x1},${y1} Q${cx},${cy} ${x2},${y2}`} />
                {/* живые кадры по магистрали — физический вид тоже показывает движение пакетов */}
                {dots.map((d) => (
                  <g key={d.key} style={{ pointerEvents: "none" }}>
                    <circle cx={d.x} cy={d.y} r={4.4} fill={d.color} opacity={0.95} stroke="#FFFFFF" strokeWidth={0.8} />
                  </g>
                ))}
                <text x={cx} y={cy - 8} textAnchor="middle" className="map-trunk-label">
                  {n}× {up ? "линк жив" : "линк не жив"}
                </text>
              </g>
            );
          })}
          {/* площадки */}
          {all.map((s) => {
            const x = px(s.x), y = py(s.y);
            const members = subtreeDevices(s.id).length;
            const kids = kidsOf(s.id).length;
            const sel = siteId === s.id;
            return (
              <g key={s.id} transform={`translate(${x},${y})`} className={`map-site ${sel ? "sel" : ""} ${carry ? "drop-ok" : ""}`}
                style={{ cursor: "pointer" }}
                onClick={(e) => { e.stopPropagation(); if (carry) placeHere(s.id); else gotoSite(s.id); }}
                onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); openContextMenu(e.clientX, e.clientY, "site", s.id); }}
              >
                <rect x="-12" y="-6" width="120" height="78" className="map-site-pad" />
                <g transform="translate(8, 0)"><SiteGlyph kind={s.kind} w={84} /></g>
                <text x="48" y="62" textAnchor="middle" className="map-site-name">{s.name}</text>
                <text x="48" y="76" textAnchor="middle" className="map-site-meta">
                  {kids ? `${kids} зданий · ` : ""}{members} устройств
                </text>
                {carry && <text x="48" y="-12" textAnchor="middle" className="map-drop">поставить сюда</text>}
              </g>
            );
          })}
        </svg>
        {/* лоток неразмещённых устройств */}
        {loose.length > 0 && (
          <div className="pv-tray">
            <div className="pv-tray-head">
              <span className="microlabel">Лоток — оборудование вне площадок ({loose.length})</span>
              <span className="pv-tray-hint">клик по устройству → взять · клик по площадке/зданию → установить · Esc — отмена</span>
            </div>
            <div className="pv-tray-list">{loose.map((n) => deviceCard(n, { inTray: true }))}</div>
          </div>
        )}
      </div>
    );
  };

  /* ---- площадка: карточки вложенных локаций + местные устройства ---- */
  const siteStage = () => {
    const kids = kidsOf(site!.id);
    const direct = devicesOf(site!.id);
    const leaf = kids.length === 0;
    if (leaf) return roomStage(site!, direct);
    return (
      <div className="pv-inside">
        <div className="pv-level-head">
          <span className="microlabel">{siteKindLabel(site!.kind)} · вложенные локации</span>
          <span className="pv-level-meta">{kids.length} локаций · {direct.length} устройств на этом уровне</span>
        </div>
        <div className="pv-cards">{kids.map((k) => siteCard(k, "inside"))}</div>
        {(direct.length > 0 || loose.length > 0 || carry) && (
          <div className="pv-shelf">
            <div className="pv-tray-head">
              <span className="microlabel">Здесь установлено ({direct.length})</span>
              {carry && <span className="pv-tray-hint">клик по карточке локации — поставить внутрь · клик по локации ниже — открыть</span>}
            </div>
            {direct.length ? <div className="pv-tray-list">{direct.map((n) => deviceCard(n))}</div>
              : <div className="pv-empty-line">пока пусто</div>}
          </div>
        )}
        {/* чертёж местной стойки, если устройства есть */}
        {direct.filter((n) => isRackDevice(n.type)).length > 0 && (
          <div className="pv-room-rack">{rackDrawing(direct)}</div>
        )}
        {loose.length > 0 && (
          <div className="pv-tray">
            <div className="pv-tray-head">
              <span className="microlabel">Лоток — вне площадок ({loose.length})</span>
              <span className="pv-tray-hint">клик по устройству → взять · клик по карточке локации — установить</span>
            </div>
            <div className="pv-tray-list">{loose.map((n) => deviceCard(n, { inTray: true }))}</div>
          </div>
        )}
        <TraceList traces={tracesOfSite(site!.id)} onGoDevice={gotoDevice} activityOf={activityColorOf} />
      </div>
    );
  };

  /* ---- помещение: стойка + полка + кабельные трассы ---- */
  const roomStage = (s: SiteCfg, direct: TopoNodeView[]) => {
    const rack = direct.filter((n) => isRackDevice(n.type));
    const shelf = direct.filter((n) => !isRackDevice(n.type));
    return (
      <div className="pv-room">
        <div className="pv-level-head">
          <span className="microlabel">{siteKindLabel(s.kind)} · помещение</span>
          <span className="pv-level-meta">
            {rack.length ? `стойка: ${rack.reduce((u, n) => u + rackUOf(n.type), 0)}U занято · ` : ""}
            {direct.length} устройств · {tracesOfSite(s.id).length} кабельных трасс
          </span>
        </div>
        <div className="pv-room-grid">
          <div className="pv-room-rack">
            {rack.length ? rackDrawing(direct) : (
              <div className="pv-empty-line tall">
                Стойка пуста — возьмите устройство из лотка и кликните сюда, затем выберите «поставить сюда».
                Правый клик по канвасу → «Добавить устройство» тоже работает.
              </div>
            )}
            {carry && (
              <button className={`pv-drop-zone ${carry ? "armed" : ""}`} onClick={() => placeHere(s.id)}>
                установить «{visibleNodes.find((n) => n.id === carry)?.hostname}» в «{s.name}»
              </button>
            )}
          </div>
          <div className="pv-room-side">
            <div className="pv-shelf">
              <div className="pv-tray-head"><span className="microlabel">Полка — настольное оборудование ({shelf.length})</span></div>
              {shelf.length ? <div className="pv-tray-list">{shelf.map((n) => deviceCard(n))}</div>
                : <div className="pv-empty-line">настольных устройств нет</div>}
            </div>
            <TraceList traces={tracesOfSite(s.id)} onGoDevice={gotoDevice} activityOf={activityColorOf} />
          </div>
        </div>
        {loose.length > 0 && (
          <div className="pv-tray">
            <div className="pv-tray-head">
              <span className="microlabel">Лоток — вне площадок ({loose.length})</span>
              <span className="pv-tray-hint">клик по устройству → взять · кнопка «установить» выше — поставить сюда</span>
            </div>
            <div className="pv-tray-list">{loose.map((n) => deviceCard(n, { inTray: true }))}</div>
          </div>
        )}
      </div>
    );
  };

  /* ---- устройство: передняя панель ---- */
  const deviceStage = () => {
    const n = device!;
    const sel = portName ? physPorts.find((p) => p.name === portName) : undefined;
    const selLink = portName ? linkOfPort(n.id, portName) : undefined;
    const farId = selLink ? (selLink.fromNode === n.id ? selLink.toNode : selLink.fromNode) : undefined;
    const farPort = selLink ? (selLink.fromNode === n.id ? selLink.toPort : selLink.fromPort) : undefined;
    const far = farId ? visibleNodes.find((x) => x.id === farId) : undefined;
    const groups: { label: string; kind: string }[] = [
      { label: "Сеть (Ethernet / SFP)", kind: "eth" },
      { label: "Управление (console / USB)", kind: "mgmt" },
      { label: "Питание", kind: "power" },
    ];
    return (
      <div className="pv-device">
        <div className="pv-dev-head">
          <span className={`pv-dev-big-ico ${!n.powered ? "off" : ""}`}>{deviceIcon(n.type, 56)}</span>
          <div className="pv-dev-title">
            <h3>{n.hostname}</h3>
            <small>{TYPE_RU[n.type] || n.type} · {n.osState === "ready" ? n.os : n.osState === "installing" ? "установка ОС…" : "ОС не установлена"}</small>
            <span className="pv-dev-badges">
              <em className={!n.powered ? "off" : "ok"}>{n.powered ? "питание есть" : "питание отключено"}</em>
              {n.site && <em>{sites.find((s) => s.id === n.site)?.name || "площадка"}</em>}
              {n.services?.length ? <em className="ok">службы: {n.services.join(", ")}</em> : null}
              {n.wifiAp && <em>Wi-Fi: {n.wifiAp}</em>}
            </span>
          </div>
          <div className="pv-dev-actions">
            <button className="btn small" onClick={() => openTerminal(n.id)}>Терминал</button>
            <button className="btn small ghost" onClick={() => openDeviceWindow(n.id)}>Панель управления</button>
            <button className="btn small ghost" onClick={() => openWebUi(n.id)}>Веб-интерфейс</button>
          </div>
        </div>

        <div className="pv-faceplate">
          <div className="pv-face-brand">
            <span className="pv-face-logo">SA</span>
            <span className="pv-face-model">{TYPE_RU[n.type] || n.type}</span>
            <span className="pv-face-sn">SA-LABS · {n.id.slice(0, 8).toUpperCase()}</span>
            <span className={`pv-face-power ${n.powered ? "on" : ""}`}><Led state={n.powered ? "up" : "off"} /> PWR</span>
          </div>
          {groups.map(({ label, kind }) => {
            const ports = physPorts.filter((p) => p.portKind === kind);
            if (!ports.length) return null;
            return (
              <div key={kind} className="pv-port-group">
                <div className="pv-port-group-label">{label}</div>
                <div className="pv-ports">
                  {ports.map((p) => {
                    const busy = !!p.connected;
                    const link = linkOfPort(n.id, p.name);
                    const act = link ? activityColorOf(link.id) : null;
                    const actLink = link ? animsOn ? anims.find((an) => an.linkId === link.id && nowV - an.t0 <= Math.max(500, an.dur)) : undefined : undefined;
                    const sender = actLink ? ((link!.fromNode === n.id && link!.fromPort === p.name) ? actLink.dir === 1 : actLink.dir === -1) : false;
                    const actTitle = act ? `${sender ? "отправка" : "приём"}: ${PKT_TITLES[actLink?.kind || ""] || "кадр"}` : undefined;
                    return (
                      <button
                        key={p.name}
                        className={`pv-port ${portName === p.name ? "sel" : ""} ${busy ? "busy" : ""} ${p.adminUp === false ? "admin-off" : ""}`}
                        onClick={() => { setPortName(portName === p.name ? null : p.name); selectNode(n.id); }}
                        title={`${p.name} · ${CONNECTOR_LABEL[(p.connector || "rj45") as keyof typeof CONNECTOR_LABEL] || p.connector}${busy ? ` · занят (${p.connected})` : ""}`}
                      >
                        <span className="pv-port-led" style={act ? { boxShadow: `0 0 7px ${act}` } : undefined}><Led state={portLed(p)} size={6} /></span>
                        {act && <span className="pv-port-act" style={{ background: act }} title={actTitle} />}
                        <ConnectorGlyph connector={p.connector} />
                        <span className="pv-port-name">{p.name}</span>
                        <small>{CONNECTOR_LABEL[(p.connector || "rj45") as keyof typeof CONNECTOR_LABEL]?.split(" (")[0] || p.connector}</small>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
          {!physPorts.length && <div className="pv-empty-line">Физических портов нет (только виртуальные интерфейсы)</div>}
        </div>

        {portName && (
          <div className="pv-conn">
            <div className="pv-conn-head">
              <span className="microlabel">Порт {portName}</span>
              <span className={`pv-conn-state ${selLink?.up ? "ok" : selLink ? "down" : "idle"}`}>
                {selLink ? (selLink.up ? "линк установлен" : "кабель есть, линка нет") : "порт свободен"}
              </span>
            </div>
            {selLink ? (
              <>
                <div className="pv-conn-grid">
                  <div><span>Кабель</span><code>{selLink.cable ? `${cableShort(selLink.cable)} · ${selLink.length} м` : selLink.type}</code></div>
                  <div><span>Скорость</span><code>{selLink.speedMbps ? `${selLink.speedMbps >= 1000 ? `${selLink.speedMbps / 1000} Гбит/с` : `${selLink.speedMbps} Мбит/с`}` : "—"}</code></div>
                  <div><span>Дальний конец</span><code>{far ? `${far.hostname}:${farPort}` : "—"}</code></div>
                  <div><span>Локация дальнего конца</span><code>{far?.site ? sites.find((s) => s.id === far.site)?.name || "—" : "вне площадок"}</code></div>
                </div>
                {far && (
                  <div className="pv-conn-actions">
                    <button className="btn small" onClick={() => gotoDevice(far.id)}>Показать «{far.hostname}»</button>
                    <button className="btn small ghost" onClick={() => useSim.getState().setCanvasMode("phys")}>Остаться в физике</button>
                  </div>
                )}
              </>
            ) : (
              <div className="pv-conn-actions">
                <button className="btn small" onClick={() => { useSim.getState().startLink(); toast(`Кабель от ${n.hostname}:${portName} — кликните второе устройство`, "info"); }}>
                  Проложить кабель от {portName}
                </button>
              </div>
            )}
          </div>
        )}

        {/* гости Proxmox: живы и управляются прямо с передней панели */}
        {n.type === "proxmox" && !!n.guests?.length && (
          <div className="pv-guests">
            <div className="pv-conn-head"><span className="microlabel">Виртуальные машины и контейнеры</span><span className="pv-level-meta">{n.guests.length}</span></div>
            <div className="pv-guest-list">
              {n.guests.map((g) => (
                <div key={g.vmid} className={`pv-guest ${g.state === "running" ? "run" : ""}`}>
                  <Led state={g.state === "running" ? "up" : "off"} size={6} />
                  <code>{g.kind === "vm" ? "VM" : "CT"} {g.vmid}</code>
                  <span className="pv-guest-name">{g.name}</span>
                  <button className="btn tiny ghost" onClick={() => guestState(n.id, g.vmid, g.state === "running" ? "stopped" : "running")}>
                    {g.state === "running" ? "стоп" : "пуск"}
                  </button>
                  <button className="btn tiny ghost" onClick={() => openTerminal(`${n.id}-v${g.vmid}`)}>терминал</button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="pv-root">
      {/* хлебные крошки */}
      <div className="pv-top">
        <div className="pv-crumbs">
          {crumb("⌂ Мир", () => gotoSite(null), !site, "world")}
          {chain.map((s, i) => crumb(s.name, () => gotoSite(s.id), i === chain.length - 1 && !device, s.id))}
          {device && crumb(device.hostname, () => setDeviceId(device.id), true, device.id)}
        </div>
        <div className="pv-top-meta">
          {sites.length} локаций · {visibleNodes.length} устройств
          {carry && <button className="btn tiny warning" onClick={() => setCarry(null)}>Отменить перенос (Esc)</button>}
        </div>
      </div>

      <div className="pv-main">
        {/* дерево локаций */}
        <aside className="pv-tree">
          <div className="pv-tree-head">
            <span className="microlabel">Локации</span>
            <div className="pv-tree-add">
              <button className="btn tiny ghost" title="Добавить город" onClick={() => siteAdd("city")}>+ город</button>
              <button className="btn tiny ghost" title="Добавить дом" onClick={() => siteAdd("house")}>+ дом</button>
              <button className="btn tiny ghost" title="Добавить квартиру" onClick={() => siteAdd("flat")}>+ кв.</button>
            </div>
          </div>
          <div className="pv-tree-body">
            <button className={`pv-tree-row root ${!siteId ? "sel" : ""}`} onClick={() => gotoSite(null)}>
              <span className="pv-tree-ico">⌂</span> Физический мир
            </button>
            {topSites.map((root) => (
              <SiteTreeRow
                key={root.id}
                site={root}
                depth={0}
                sites={sites}
                kidsOf={kidsOf}
                subtreeCount={subtreeDevices}
                currentId={siteId}
                device={device}
                open={openTree}
                toggle={(id) => setOpenTree((o) => ({ ...o, [id]: !o[id] }))}
                onOpen={gotoSite}
                looseCount={loose.length}
              />
            ))}
            {loose.length > 0 && (
              <div className="pv-tree-loose">{loose.length} устройств вне площадок — смотрите лоток</div>
            )}
          </div>
        </aside>

        {/* сцена уровня */}
        <section className="pv-stage">
          {device ? deviceStage() : site ? siteStage() : worldStage()}
        </section>
      </div>

      <div className="pv-hint">
        клик по карточке — открыть · двойной клик по устройству — панель управления · правый клик — меню ·
        лоток → клик по устройству → клик по площадке = установить · 1–6 — режимы канваса
      </div>
    </div>
  );
}

/* ---------- рекурсивная строка дерева локаций ---------- */
function SiteTreeRow(props: {
  site: SiteCfg;
  depth: number;
  sites: SiteCfg[];
  kidsOf: (id: string | undefined | null) => SiteCfg[];
  subtreeCount: (id: string) => TopoNodeView[];
  currentId: string | null;
  device: TopoNodeView | null;
  open: Record<string, boolean>;
  toggle: (id: string) => void;
  onOpen: (id: string) => void;
  looseCount: number;
}) {
  const { site, depth, kidsOf, subtreeCount, currentId, device, open, toggle, onOpen } = props;
  const kids = kidsOf(site.id);
  const isOpen = !!open[site.id];
  const count = subtreeCount(site.id).length;
  const here = device?.site === site.id;
  return (
    <>
      <button
        className={`pv-tree-row ${currentId === site.id ? "sel" : ""}`}
        style={{ paddingLeft: 10 + depth * 14 }}
        onClick={() => onOpen(site.id)}
        title={`Открыть «${site.name}»`}
      >
        {kids.length > 0 ? (
          <span className="pv-tree-caret" onClick={(e) => { e.stopPropagation(); toggle(site.id); }}>
            {isOpen ? "▾" : "▸"}
          </span>
        ) : <span className="pv-tree-caret none">·</span>}
        <span className="pv-tree-ico"><SiteGlyph kind={site.kind} w={20} /></span>
        <span className="pv-tree-name">{site.name}</span>
        <small>{count || ""}</small>
        {here && <em className="pv-tree-here">устройство здесь</em>}
      </button>
      {isOpen && kids.map((k) => <SiteTreeRow key={k.id} {...props} site={k} depth={depth + 1} />)}
    </>
  );
}

/* ---------- список кабельных трасс площадки ---------- */
function TraceList(props: {
  traces: { link: TopoLinkView; a?: TopoNodeView; b?: TopoNodeView }[];
  onGoDevice: (id: string) => void;
  activityOf?: (linkId: string) => string | null;
}) {
  const { traces, onGoDevice, activityOf } = props;
  if (!traces.length) return null;
  return (
    <div className="pv-traces">
      <div className="pv-tray-head"><span className="microlabel">Кабельные трассы ({traces.length})</span></div>
      <div className="pv-trace-list">
        {traces.slice(0, 12).map(({ link, a, b }) => {
          const act = activityOf?.(link.id) || null;
          return (
            <button key={link.id} className={`pv-trace ${link.up ? "up" : "down"}`} onClick={() => { if (a) onGoDevice(a.id); }}
              title={act ? "по этой трассе сейчас идут кадры" : undefined}>
              <span className={`pv-trace-dot ${link.up ? "up" : "down"} ${act ? "live" : ""}`}
                style={act ? { background: act, boxShadow: `0 0 7px ${act}` } : undefined} />
              <code>{a?.hostname || "?"}:{link.fromPort}</code>
              <span className="pv-trace-arrow">⇄</span>
              <code>{b?.hostname || "?"}:{link.toPort}</code>
              <small>{link.cable ? cableShort(link.cable) : link.type} · {link.length} м</small>
            </button>
          );
        })}
        {traces.length > 12 && <div className="pv-empty-line">и ещё {traces.length - 12} трасс…</div>}
      </div>
    </div>
  );
}
