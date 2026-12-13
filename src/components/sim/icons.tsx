/* SA Labs — SVG-иконки устройств (дизайн-система: тёмный сетевой вайб, cyan/violet) */

export function IconPC({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <rect x="6" y="8" width="36" height="24" rx="3" fill="#152238" stroke="#3b82f6" strokeWidth="2" />
      <rect x="10" y="12" width="28" height="16" rx="1.5" fill="#0ea5e9" opacity="0.25" />
      <path d="M10 12h28v16H10z" fill="url(#pcg)" opacity="0.35" />
      <rect x="19" y="35" width="10" height="3" rx="1" fill="#3b82f6" />
      <rect x="14" y="38" width="20" height="3" rx="1.5" fill="#1d4ed8" />
      <defs>
        <linearGradient id="pcg" x1="10" y1="12" x2="38" y2="28">
          <stop stopColor="#06b6d4" /><stop offset="1" stopColor="#8b5cf6" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function IconServer({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <rect x="8" y="6" width="32" height="36" rx="3" fill="#152238" stroke="#8b5cf6" strokeWidth="2" />
      <rect x="12" y="10" width="24" height="7" rx="1.5" fill="#8b5cf6" opacity="0.35" />
      <rect x="12" y="20" width="24" height="7" rx="1.5" fill="#8b5cf6" opacity="0.25" />
      <rect x="12" y="30" width="24" height="7" rx="1.5" fill="#8b5cf6" opacity="0.18" />
      <circle cx="16" cy="13.5" r="1.6" fill="#34d399" />
      <circle cx="16" cy="23.5" r="1.6" fill="#34d399" />
      <circle cx="16" cy="33.5" r="1.6" fill="#f59e0b" />
    </svg>
  );
}

export function IconSwitch({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <rect x="5" y="14" width="38" height="20" rx="3" fill="#152238" stroke="#06b6d4" strokeWidth="2" />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <rect key={i} x={9 + i * 5.4} y={i % 2 ? 24 : 18} width="3.6" height="6" rx="0.8" fill={i % 2 ? "#0e7490" : "#06b6d4"} />
      ))}
      <path d="M14 10l4-4M30 8l4 4" stroke="#67e8f9" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function IconRouter({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <ellipse cx="24" cy="18" rx="18" ry="8" fill="#152238" stroke="#3b82f6" strokeWidth="2" />
      <path d="M12 18h6M30 18h6M24 12v-3M24 24v3" stroke="#60a5fa" strokeWidth="2" strokeLinecap="round" />
      <path d="M9 30c5 3 25 3 30 0" stroke="#3b82f6" strokeWidth="2" fill="none" />
      <path d="M6 36c6 3.4 30 3.4 36 0" stroke="#1d4ed8" strokeWidth="2" fill="none" opacity="0.7" />
      <circle cx="24" cy="18" r="3" fill="#06b6d4" />
    </svg>
  );
}

export function IconCable({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path d="M3 17c4 0 5-10 9-10s5 10 9 10" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" />
      <circle cx="3" cy="17" r="2" fill="#f59e0b" />
      <circle cx="21" cy="17" r="2" fill="#f59e0b" />
    </svg>
  );
}

export function IconDelete({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

export function IconTerminal({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <rect x="3" y="4" width="18" height="16" rx="2" stroke="currentColor" strokeWidth="2" />
      <path d="M7 9l3 3-3 3M12 15h5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function deviceIcon(type: string, size = 44) {
  switch (type) {
    case "router": return <IconRouter size={size} />;
    case "switch-l2": return <IconSwitch size={size} />;
    case "server": return <IconServer size={size} />;
    default: return <IconPC size={size} />;
  }
}
