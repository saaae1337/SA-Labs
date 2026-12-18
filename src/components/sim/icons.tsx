/* SA Labs — SVG-иконки устройств v2: чертёжный стиль, жёсткие линии,
   без градиентов и свечения. Палитра консоли: графит + янтарь. */

const STROKE = "#C5CCD8";

export function IconPC({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <rect x="7" y="9" width="34" height="22" fill="#14161C" stroke={STROKE} strokeWidth="1.6" />
      <rect x="10.5" y="12.5" width="27" height="15" fill="none" stroke="#0B7D67" strokeWidth="1" opacity="0.85" />
      <path d="M10.5 21.5h27M14 12.5v9M20 12.5v9" stroke="#0B7D67" strokeWidth="0.9" opacity="0.4" />
      <path d="M22 31v4M26 31v4" stroke={STROKE} strokeWidth="1.6" />
      <rect x="16" y="35" width="16" height="4" fill="#14161C" stroke={STROKE} strokeWidth="1.4" />
    </svg>
  );
}

export function IconServer({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <rect x="9" y="7" width="30" height="34" fill="#14161C" stroke={STROKE} strokeWidth="1.6" />
      {[11.5, 19.5, 27.5].map((y, i) => (
        <g key={i}>
          <rect x="12.5" y={y} width="23" height="5.4" fill="none" stroke={STROKE} strokeWidth="1.1" opacity={0.9 - i * 0.18} />
          <circle cx="15.6" cy={y + 2.7} r="1.1" fill={i === 2 ? "#0B7D67" : "#148A50"} />
        </g>
      ))}
      <path d="M18 38h12M18 40.5h7" stroke={STROKE} strokeWidth="1.2" opacity="0.6" />
    </svg>
  );
}

export function IconSwitch({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <rect x="5" y="15" width="38" height="18" fill="#14161C" stroke={STROKE} strokeWidth="1.6" />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <rect key={i} x={8.6 + i * 4.1} y={i % 2 ? 25 : 18} width="2.6" height="5" fill={i % 3 === 0 ? "#0B7D67" : STROKE} opacity={i % 3 === 0 ? 0.95 : 0.55} />
      ))}
      <path d="M5 38h38M38 15v-5M10 15v-5" stroke={STROKE} strokeWidth="1.2" opacity="0.5" />
      <circle cx="10" cy="8" r="1.6" fill="#0B7D67" />
      <circle cx="38" cy="8" r="1.6" fill="none" stroke={STROKE} strokeWidth="1.1" />
    </svg>
  );
}

export function IconRouter({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <rect x="8" y="14" width="32" height="20" fill="#14161C" stroke={STROKE} strokeWidth="1.6" />
      <circle cx="24" cy="24" r="6.5" fill="none" stroke="#0B7D67" strokeWidth="1.3" />
      <path d="M24 20.5v7M20.5 24h7" stroke="#0B7D67" strokeWidth="1.3" />
      <path d="M11 18.5h5M11 29.5h5M32 18.5h5M32 29.5h5" stroke={STROKE} strokeWidth="1.3" opacity="0.6" />
      <path d="M16 41c2.6 0 2.6-2 5.3-2s2.7 2 5.4 2 2.6-2 5.3-2" stroke={STROKE} strokeWidth="1.3" opacity="0.7" />
      <path d="M8 8.5h6M8 11.5h4" stroke="#0B7D67" strokeWidth="1.1" opacity="0.75" />
    </svg>
  );
}


export function IconMikrotik({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <rect x="7" y="15" width="34" height="18" fill="#14161C" stroke={STROKE} strokeWidth="1.6" />
      <path d="M7 20.5h34" stroke={STROKE} strokeWidth="1" opacity="0.55" />
      {[11, 16, 21, 26, 31].map((x, i) => (
        <g key={i}>
          <rect x={x} y={23.5} width="3" height="6" fill="#14161C" stroke={STROKE} strokeWidth="1" />
          <circle cx={x + 1.5} cy={22.4} r="1" fill={i === 0 ? "#148A50" : "#0B7D67"} />
        </g>
      ))}
      <text x="24" y="40" textAnchor="middle" style={{ font: "700 7px 'IBM Plex Mono', monospace", fill: "#0B7D67", letterSpacing: "0.1em" }}>MT</text>
    </svg>
  );
}

export function IconLaptop({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <rect x="11" y="10" width="26" height="18" fill="#14161C" stroke={STROKE} strokeWidth="1.6" />
      <rect x="14" y="13" width="20" height="12" fill="none" stroke="#0B7D67" strokeWidth="0.9" opacity="0.75" />
      <path d="M6 33h36l-3 4H9l-3-4z" fill="#14161C" stroke={STROKE} strokeWidth="1.5" />
      <path d="M21 35h6" stroke={STROKE} strokeWidth="1.2" />
      <path d="M30 16h9M30 19h6" stroke="#0B7D67" strokeWidth="1" opacity="0.6" />
    </svg>
  );
}

export function IconPhone({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <rect x="15" y="6" width="18" height="36" rx="1" fill="#14161C" stroke={STROKE} strokeWidth="1.6" />
      <rect x="18" y="11" width="12" height="24" fill="none" stroke="#0B7D67" strokeWidth="0.9" opacity="0.8" />
      <path d="M18 15h12M18 20h12" stroke="#0B7D67" strokeWidth="0.8" opacity="0.35" />
      <circle cx="24" cy="38.6" r="1.6" stroke={STROKE} strokeWidth="1.1" />
      <path d="M36 14v8M36 26v2" stroke={STROKE} strokeWidth="1.3" opacity="0.6" />
    </svg>
  );
}

export function IconFirewall({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <rect x="6" y="13" width="36" height="22" fill="#14161C" stroke={STROKE} strokeWidth="1.6" />
      {[0, 1, 2].map((r) =>
        [0, 1, 2, 3, 4].map((c) => (
          <rect key={`${r}-${c}`} x={9 + c * 6.8} y={16 + r * 6} width="5.6" height="4.6" fill={(r + c) % 2 ? "#E2453C" : "#14161C"} stroke={(r + c) % 2 ? "#E2453C" : STROKE} strokeWidth={0.8} opacity={(r + c) % 2 ? 0.85 : 0.6} />
        )),
      )}
      <path d="M6 40h36" stroke={STROKE} strokeWidth="1.3" opacity="0.55" />
      <path d="M40 7v5M33 7v3" stroke="#0B7D67" strokeWidth="1.1" opacity="0.7" />
    </svg>
  );
}

export function IconProxmox({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <rect x="7" y="8" width="34" height="32" fill="#14161C" stroke={STROKE} strokeWidth="1.6" />
      <rect x="11" y="12" width="26" height="7" fill="none" stroke="#E2453C" strokeWidth="1.1" />
      <rect x="11" y="22" width="12" height="7" fill="none" stroke="#0B7D67" strokeWidth="1.1" />
      <rect x="25" y="22" width="12" height="7" fill="none" stroke="#2E7DD1" strokeWidth="1.1" />
      <rect x="11" y="32" width="26" height="4" fill="none" stroke={STROKE} strokeWidth="1" opacity="0.7" />
      <path d="M31 25.5l3 0m0 0l-1.6-1.6M34 25.5l-1.6 1.6" stroke="#2E7DD1" strokeWidth="0.9" />
      <path d="M17 25.5h-3m0 0 1.6-1.6M14 25.5l1.6 1.6" stroke="#0B7D67" strokeWidth="0.9" />
    </svg>
  );
}

export function IconPdu({ size = 44 }: { size?: number }) {
  // PDU стойки: вертикальный блок с розетками C13
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <rect x="14" y="5" width="20" height="38" fill="#14161C" stroke={STROKE} strokeWidth="1.6" />
      {[10, 17, 24, 31].map((y, i) => (
        <g key={i}>
          <rect x="18" y={y} width="12" height="4.6" rx="0.6" fill="none" stroke={i === 0 ? "#0B7D67" : STROKE} strokeWidth="1.1" />
          <circle cx="21" cy={y + 2.3} r="0.8" fill={i === 0 ? "#0B7D67" : STROKE} opacity={i === 0 ? 1 : 0.6} />
          <circle cx="27" cy={y + 2.3} r="0.8" fill={i === 0 ? "#0B7D67" : STROKE} opacity={i === 0 ? 1 : 0.6} />
        </g>
      ))}
      <path d="M24 1.5v3.5M17 1.5v2M31 1.5v2" stroke="#0B7D67" strokeWidth="1.2" opacity="0.8" />
      <path d="M14 43h20" stroke={STROKE} strokeWidth="1.4" opacity="0.6" />
    </svg>
  );
}

export function IconUps({ size = 44 }: { size?: number }) {
  // ИБП: корпус с индикатором батареи и молнией
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <rect x="11" y="8" width="26" height="32" rx="2.4" fill="#14161C" stroke={STROKE} strokeWidth="1.6" />
      <path d="M25.4 14l-5.6 9h4.4l-2.4 8 6.8-10.2h-4.6l2.6-6.8z" fill="#F5B81C" stroke="none" />
      <rect x="15" y="34" width="18" height="2.6" rx="1.3" fill="none" stroke="#0B7D67" strokeWidth="1.1" />
      <rect x="15" y="34" width="11" height="2.6" rx="1.3" fill="#0B7D67" />
      <circle cx="33.5" cy="12" r="1.3" fill="#0B7D67" />
      <path d="M11 40h26" stroke={STROKE} strokeWidth="1.4" opacity="0.6" />
    </svg>
  );
}

/* ---- функциональные иконки ---- */

export function IconSwitchL3({ size = 44 }: { size?: number }) {
  // коммутатор L3: пластина с портами + стрелки маршрутизации (SVI)
  return (
    <svg width={size} height={size} viewBox="0 0 44 44" fill="none">
      <rect x="4" y="14" width="36" height="16" stroke="currentColor" strokeWidth="1.8" />
      {[8, 13, 18, 23, 28, 33].map((x) => (
        <rect key={x} x={x} y="26" width="3" height="4" fill="currentColor" />
      ))}
      <path d="M9 8h11l-3-3m3 3-3 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
      <path d="M35 36H24l3-3m-3 3 3 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
    </svg>
  );
}

export function IconCog({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="3.2" stroke="currentColor" strokeWidth="1.7" />
      <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5 5l2.1 2.1M16.9 16.9L19 19M19 5l-2.1 2.1M7.1 16.9L5 19" stroke="currentColor" strokeWidth="1.7" strokeLinecap="square" />
    </svg>
  );
}

export function IconFile({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path d="M6 3h8l4 4v14H6z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M14 3v4h4" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    </svg>
  );
}

export function IconCable({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path d="M3 17c4 0 5-10 9-10s5 10 9 10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" />
      <rect x="1.6" y="15.6" width="3" height="3" fill="currentColor" />
      <rect x="19.6" y="15.6" width="3" height="3" fill="currentColor" />
    </svg>
  );
}

export function IconDelete({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="square" />
    </svg>
  );
}

export function IconTerminal({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <rect x="3" y="4" width="18" height="16" stroke="currentColor" strokeWidth="1.8" />
      <path d="M7 9l3 3-3 3M12.5 15H17" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" />
    </svg>
  );
}

export function IconCommand({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path d="M9 9V6.5A2.5 2.5 0 1 0 6.5 9H9zm0 0v6m0-6h6m-6 6v2.5A2.5 2.5 0 1 1 6.5 15H9zm6-6V6.5A2.5 2.5 0 1 1 17.5 9H15zm0 0v6m0 0h2.5a2.5 2.5 0 1 1-2.5 2.5V15z" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  );
}

export function IconBolt({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path d="M13 3L5 13h6l-1 8 8-11h-6l1-7z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    </svg>
  );
}

export function IconShield({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    </svg>
  );
}

export function IconSearch({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <circle cx="10.5" cy="10.5" r="6.5" stroke="currentColor" strokeWidth="1.8" />
      <path d="M15.5 15.5L21 21" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" />
    </svg>
  );
}

export function IconPrinter({ size = 44 }: { size?: number }) {
  // сетевой принтер: корпус + лоток бумаги + мигающий индикатор
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <rect x="14" y="6" width="20" height="10" fill="#14161C" stroke={STROKE} strokeWidth="1.6" />
      <rect x="8" y="16" width="32" height="16" fill="#14161C" stroke={STROKE} strokeWidth="1.6" />
      <circle cx="13.5" cy="20.5" r="1.5" fill="#0B7D67" />
      <rect x="27" y="19" width="10" height="2.6" fill="none" stroke={STROKE} strokeWidth="1" opacity="0.7" />
      <rect x="27" y="23.5" width="10" height="2.6" fill="none" stroke={STROKE} strokeWidth="1" opacity="0.7" />
      <rect x="13" y="32" width="22" height="8" fill="none" stroke={STROKE} strokeWidth="1.3" />
      <path d="M16 34h12M16 36.5h8" stroke={STROKE} strokeWidth="1" opacity="0.55" />
    </svg>
  );
}

export function IconAP({ size = 44 }: { size?: number }) {
  // точка доступа: коробка с двумя дугами радиосигнала
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <rect x="12" y="26" width="24" height="14" fill="#14161C" stroke={STROKE} strokeWidth="1.6" />
      <rect x="16" y="30" width="16" height="6" fill="none" stroke="#0B7D67" strokeWidth="1" opacity="0.8" />
      <path d="M17 22a14 14 0 0 1 14 0" stroke="#0B7D67" strokeWidth="1.6" strokeLinecap="square" />
      <path d="M12 16a21 21 0 0 1 24 0" stroke="#0B7D67" strokeWidth="1.3" opacity="0.55" strokeLinecap="square" />
      <circle cx="24" cy="26" r="2.2" fill="#0B7D67" />
      <path d="M24 40v4" stroke={STROKE} strokeWidth="1.4" opacity="0.6" />
    </svg>
  );
}

export function IconCloud({ size = 44 }: { size?: number }) {
  // облако провайдера: жёсткий чертёжный контур + антенна
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <path d="M12 32h26a6 6 0 0 0 0-12 9 9 0 0 0-17-4 7 7 0 0 0-9 7 5 5 0 0 0 0 9z" fill="#14161C" stroke="#0B7D67" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M18 22h12M18 26h12M18 30h8" stroke="#0B7D67" strokeWidth="1.1" opacity="0.65" />
      <path d="M24 32v6M24 38l-3 3M24 38l3 3" stroke={STROKE} strokeWidth="1.3" opacity="0.7" />
    </svg>
  );
}

export function IconWifi({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path d="M4 9.5a12 12 0 0 1 16 0M7 13a8 8 0 0 1 10 0M10 16.5a4 4 0 0 1 4 0" stroke="currentColor" strokeWidth="1.7" strokeLinecap="square" />
      <circle cx="12" cy="19.5" r="1.4" fill="currentColor" />
    </svg>
  );
}

export function IconGlobe({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.7" />
      <path d="M3.5 12h17M12 3.5c2.6 2.4 2.6 14.6 0 17M12 3.5c-2.6 2.4-2.6 14.6 0 17" stroke="currentColor" strokeWidth="1.3" opacity="0.8" />
    </svg>
  );
}

/* NAS — 4 отсека для дисков + индикатор RAID */
export function IconNas({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <rect x="7" y="9" width="34" height="30" fill="#14161C" stroke={STROKE} strokeWidth="1.6" />
      {[13, 20.5, 28].map((y, i) => (
        <g key={i}>
          <rect x="10.5" y={y} width="27" height="5" fill="none" stroke={STROKE} strokeWidth="1.1" opacity={0.85 - i * 0.1} />
          <circle cx={13.6 + i * 0} cy={y + 2.5} r="1.05" fill="#148A50" />
          <path d={`M${20 + i * 4} ${y + 2.5}h${11 - i * 2}`} stroke={STROKE} strokeWidth="1" opacity="0.5" />
        </g>
      ))}
      <circle cx="35" cy="34.8" r="1.5" fill="#0B7D67" />
      <path d="M12 36.5h14" stroke={STROKE} strokeWidth="1.1" opacity="0.6" />
    </svg>
  );
}

export function IconCamera({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <circle cx="24" cy="22" r="13" fill="#14161C" stroke={STROKE} strokeWidth="1.6" />
      <circle cx="24" cy="22" r="8.5" fill="none" stroke={STROKE} strokeWidth="1.1" opacity="0.8" />
      <circle cx="24" cy="22" r="4.5" fill="none" stroke="#0B7D67" strokeWidth="1.2" />
      <circle cx="24" cy="22" r="1.8" fill="#0B7D67" />
      <path d="M37 13l6-4v22l-6-4" fill="none" stroke={STROKE} strokeWidth="1.4" />
      <path d="M18 41h12M24 35v6" stroke={STROKE} strokeWidth="1.6" />
      <path d="M20 9.5c1.5-1.8 6.5-1.8 8 0" stroke="#148A50" strokeWidth="1.1" opacity="0.85" />
    </svg>
  );
}

export function IconPi({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <rect x="9" y="14" width="30" height="24" fill="#14161C" stroke={STROKE} strokeWidth="1.6" />
      {[14.5, 20, 25.5, 31].map((x, i) => (
        <rect key={i} x={x} y="17.5" width="3" height="5.5" fill="none" stroke={STROKE} strokeWidth="0.9" opacity="0.8" />
      ))}
      <rect x="26" y="24" width="9" height="8" fill="none" stroke="#0B7D67" strokeWidth="1" opacity="0.85" />
      <path d="M28 26h5M28 28.5h5M28 31h3" stroke="#0B7D67" strokeWidth="0.8" opacity="0.7" />
      <rect x="13" y="28" width="9" height="6" fill="none" stroke="#2E7DD1" strokeWidth="1" opacity="0.8" />
      <path d="M15 30h5M15 32h5" stroke="#2E7DD1" strokeWidth="0.8" opacity="0.7" />
      <circle cx="36.5" cy="34.5" r="1.5" fill="#148A50" />
    </svg>
  );
}

export function deviceIcon(type: string, size = 44) {
  switch (type) {
    case "router": return <IconRouter size={size} />;
    case "switch-l2": return <IconSwitch size={size} />;
    case "switch-l3": return <IconSwitchL3 size={size} />;
    case "server": return <IconServer size={size} />;
    case "nas": return <IconNas size={size} />;
    case "camera": return <IconCamera size={size} />;
    case "pi": return <IconPi size={size} />;
    case "laptop": return <IconLaptop size={size} />;
    case "phone": return <IconPhone size={size} />;
    case "firewall": return <IconFirewall size={size} />;
    case "proxmox": return <IconProxmox size={size} />;
    case "pdu": return <IconPdu size={size} />;
    case "ups": return <IconUps size={size} />;
    case "printer": return <IconPrinter size={size} />;
    case "ap": return <IconAP size={size} />;
    case "cloud": return <IconCloud size={size} />;
    case "mikrotik": return <IconMikrotik size={size} />;
    default: return <IconPC size={size} />;
  }
}

/* ---------- глифы разъёмов и кабелей ---------- */

export function ConnectorGlyph({ connector, size = 13 }: { connector?: string; size?: number }) {
  const c = connector || "rj45";
  const col = c === "sfp" ? "#2E7DD1" : c === "qsfp" ? "#FDD663" : c === "console" || c === "usba" || c === "usbc" ? "#DD7A1C" : c === "c13" || c === "c14" ? "#E2453C" : "#B7C0D1";
  if (c === "sfp") {
    return (
      <svg width={size} height={size} viewBox="0 0 14 14" fill="none">
        <rect x="2" y="3" width="10" height="8" stroke={col} strokeWidth="1.3" />
        <rect x="4.4" y="5.4" width="5.2" height="3.2" fill={col} opacity="0.8" />
      </svg>
    );
  }
  if (c === "qsfp") {
    return (
      <svg width={size} height={size} viewBox="0 0 14 14" fill="none">
        <rect x="1.6" y="3" width="10.8" height="8" stroke={col} strokeWidth="1.3" />
        <path d="M3.6 5.4h6.8M3.6 7h6.8M3.6 8.6h6.8" stroke={col} strokeWidth="0.9" opacity="0.85" />
      </svg>
    );
  }
  if (c === "console" || c === "usba") {
    return (
      <svg width={size} height={size} viewBox="0 0 14 14" fill="none">
        <rect x="2.6" y="4" width="8.8" height="6" stroke={col} strokeWidth="1.3" />
        <path d="M4.6 4V2.4h4.8V4" stroke={col} strokeWidth="1.2" />
      </svg>
    );
  }
  if (c === "usbc") {
    return (
      <svg width={size} height={size} viewBox="0 0 14 14" fill="none">
        <rect x="1.8" y="4.4" width="10.4" height="5.2" rx="2.6" stroke={col} strokeWidth="1.3" />
        <path d="M4.6 7h4.8" stroke={col} strokeWidth="1.1" opacity="0.8" />
      </svg>
    );
  }
  if (c === "c13") {
    return (
      <svg width={size} height={size} viewBox="0 0 14 14" fill="none">
        <rect x="2" y="3" width="10" height="8" stroke={col} strokeWidth="1.3" />
        <circle cx="4.8" cy="7" r="1.1" fill={col} />
        <path d="M8.4 5.6v2.8M10.2 5.6v2.8" stroke={col} strokeWidth="1.4" />
      </svg>
    );
  }
  if (c === "c14") {
    return (
      <svg width={size} height={size} viewBox="0 0 14 14" fill="none">
        <rect x="2" y="3" width="10" height="8" stroke={col} strokeWidth="1.3" />
        <path d="M4 5.6v2.8M5.9 5.6v2.8M10 5.6v2.8" stroke={col} strokeWidth="1.4" />
      </svg>
    );
  }
  if (c === "virtual") {
    return (
      <svg width={size} height={size} viewBox="0 0 14 14" fill="none">
        <path d="M2.5 7h9M7 2.5v9" stroke={col} strokeWidth="1.2" opacity="0.7" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" fill="none">
      <rect x="2" y="3.4" width="10" height="7.2" stroke={col} strokeWidth="1.3" />
      <path d="M4 6.8h6M4 8.8h4" stroke={col} strokeWidth="1" opacity="0.7" />
    </svg>
  );
}

export function CableGlyph({ cable, size = 13 }: { cable?: string; size?: number }) {
  const id = cable || "utp-cat5e";
  const col = id === "smf-lc" || id === "smf-er" ? "#FDD663"
    : id.startsWith("mmf") ? "#FA903E"
    : id === "dac-40g" ? "#FDD663"
    : id.startsWith("dac") || id.startsWith("aoc") ? "#2E7DD1"
    : id === "console" || id === "console-c" || id === "usb-eth-c" ? "#DD7A1C"
    : id === "power" ? "#E2453C"
    : id === "utp-crossover" ? "#0B7D67"
    : "#B7C0D1";
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" fill="none">
      <path d="M1.5 11c3 0 4-8 5.5-8s2.5 8 5.5 8" stroke={col} strokeWidth="1.5" />
    </svg>
  );
}
