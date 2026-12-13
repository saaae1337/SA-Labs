/* SA Labs — SVG-иконки устройств v2: чертёжный стиль, жёсткие линии,
   без градиентов и свечения. Палитра консоли: графит + янтарь. */

const STROKE = "#B9B4A4";

export function IconPC({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <rect x="7" y="9" width="34" height="22" fill="#12140F" stroke={STROKE} strokeWidth="1.6" />
      <rect x="10.5" y="12.5" width="27" height="15" fill="none" stroke="#FFB224" strokeWidth="1" opacity="0.85" />
      <path d="M10.5 21.5h27M14 12.5v9M20 12.5v9" stroke="#FFB224" strokeWidth="0.9" opacity="0.4" />
      <path d="M22 31v4M26 31v4" stroke={STROKE} strokeWidth="1.6" />
      <rect x="16" y="35" width="16" height="4" fill="#12140F" stroke={STROKE} strokeWidth="1.4" />
    </svg>
  );
}

export function IconServer({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <rect x="9" y="7" width="30" height="34" fill="#12140F" stroke={STROKE} strokeWidth="1.6" />
      {[11.5, 19.5, 27.5].map((y, i) => (
        <g key={i}>
          <rect x="12.5" y={y} width="23" height="5.4" fill="none" stroke={STROKE} strokeWidth="1.1" opacity={0.9 - i * 0.18} />
          <circle cx="15.6" cy={y + 2.7} r="1.1" fill={i === 2 ? "#FFB224" : "#67C97C"} />
        </g>
      ))}
      <path d="M18 38h12M18 40.5h7" stroke={STROKE} strokeWidth="1.2" opacity="0.6" />
    </svg>
  );
}

export function IconSwitch({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <rect x="5" y="15" width="38" height="18" fill="#12140F" stroke={STROKE} strokeWidth="1.6" />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <rect key={i} x={8.6 + i * 4.1} y={i % 2 ? 25 : 18} width="2.6" height="5" fill={i % 3 === 0 ? "#FFB224" : STROKE} opacity={i % 3 === 0 ? 0.95 : 0.55} />
      ))}
      <path d="M5 38h38M38 15v-5M10 15v-5" stroke={STROKE} strokeWidth="1.2" opacity="0.5" />
      <circle cx="10" cy="8" r="1.6" fill="#FFB224" />
      <circle cx="38" cy="8" r="1.6" fill="none" stroke={STROKE} strokeWidth="1.1" />
    </svg>
  );
}

export function IconRouter({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <rect x="8" y="14" width="32" height="20" fill="#12140F" stroke={STROKE} strokeWidth="1.6" />
      <circle cx="24" cy="24" r="6.5" fill="none" stroke="#FFB224" strokeWidth="1.3" />
      <path d="M24 20.5v7M20.5 24h7" stroke="#FFB224" strokeWidth="1.3" />
      <path d="M11 18.5h5M11 29.5h5M32 18.5h5M32 29.5h5" stroke={STROKE} strokeWidth="1.3" opacity="0.6" />
      <path d="M16 41c2.6 0 2.6-2 5.3-2s2.7 2 5.4 2 2.6-2 5.3-2" stroke={STROKE} strokeWidth="1.3" opacity="0.7" />
      <path d="M8 8.5h6M8 11.5h4" stroke="#FFB224" strokeWidth="1.1" opacity="0.75" />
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

export function deviceIcon(type: string, size = 44) {
  switch (type) {
    case "router": return <IconRouter size={size} />;
    case "switch-l2": return <IconSwitch size={size} />;
    case "switch-l3": return <IconSwitchL3 size={size} />;
    case "server": return <IconServer size={size} />;
    default: return <IconPC size={size} />;
  }
}
