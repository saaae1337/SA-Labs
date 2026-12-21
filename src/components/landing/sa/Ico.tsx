"use client";

/* Инлайновые SVG-иконки — замена шрифту Material Symbols Rounded на
   лендинге и в документации. Почему не шрифт:
   1) нет внешнего запроса к fonts.googleapis/gstatic — страница рендерится
      мгновенно и работает офлайн (PWA-принцип проекта);
   2) шрифт с display:block при медленной сети или блокировке CDN показывал
      сырые лигатуры («wifi», «router» текстом) — SVG лишён этого дефекта.
   Сетка 24×24, stroke = currentColor, толщина/скругления — в классе .sa-ico. */

import type { CSSProperties } from "react";

const S = { fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const dot = (cx: number, cy: number, r = 1) => <circle cx={cx} cy={cy} r={r} fill="currentColor" stroke="none" />;

const PATHS: Record<string, React.ReactNode> = {
  /* ---------- стрелки и управление ---------- */
  arrow_forward: <><path d="M4 12h15" {...S} /><path d="M13 5l7 7-7 7" {...S} /></>,
  arrow_outward: <><path d="M7 17L17 7" {...S} /><path d="M9 7h8v8" {...S} /></>,
  arrow_upward: <><path d="M12 20V5" {...S} /><path d="M5 12l7-7 7 7" {...S} /></>,
  expand_more: <path d="M6 9l6 6 6-6" {...S} />,
  chevron_right: <path d="M9 5l7 7-7 7" {...S} />,
  close: <path d="M6 6l12 12M18 6L6 18" {...S} />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" {...S} />,
  unfold_more: <><path d="M8 8l4-4 4 4" {...S} /><path d="M8 16l4 4 4-4" {...S} /></>,
  unfold_less: <><path d="M8 4l4 4 4-4" {...S} /><path d="M8 20l4-4 4 4" {...S} /></>,
  pause: <path d="M8 5v14M16 5v14" {...S} strokeWidth={2.6} />,
  play_arrow: <path d="M8 5v14l11-7z" fill="currentColor" stroke="none" />,
  check: <path d="M4 12.5l5 5L20 6.5" {...S} strokeWidth={2} />,
  check_circle: <><circle cx="12" cy="12" r="8.6" {...S} /><path d="M8 12.5l2.8 2.8L16.4 9" {...S} /></>,
  radio_button_unchecked: <circle cx="12" cy="12" r="7.6" {...S} />,
  content_copy: <><rect x="9" y="9" width="11" height="11" rx="1.6" {...S} /><path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5" {...S} /></>,
  search: <><circle cx="11" cy="11" r="6.5" {...S} /><path d="M16 16l4.5 4.5" {...S} /></>,
  list: <><path d="M8.5 6H21M8.5 12H21M8.5 18H21" {...S} />{dot(4, 6)}{dot(4, 12)}{dot(4, 18)}</>,
  power: <><path d="M12 3v8" {...S} /><path d="M17.7 6.3a8 8 0 1 1-11.4 0" {...S} /></>,

  /* ---------- стрелки-уточнения ---------- */
  auto_awesome: <><path d="M12 3.5l1.8 4.9 4.9 1.8-4.9 1.8-1.8 4.9-1.8-4.9-4.9-1.8 4.9-1.8z" {...S} /><path d="M18.6 15.4l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" {...S} strokeWidth={1.4} /></>,
  bolt: <path d="M13 3L5.5 13.5H11L9.8 21l7.7-10.5H12z" fill="currentColor" stroke="none" />,
  bug_report: <><path d="M12 7.5a4 4 0 0 1 4 4V15a4 4 0 0 1-8 0v-3.5a4 4 0 0 1 4-4z" {...S} /><path d="M8.5 12H4.5M8.5 15.2l-3 3M8.5 9l-3-3M15.5 12h4M15.5 15.2l3 3M15.5 9l3-3" {...S} /><path d="M10.2 7l-1.4-2M13.8 7l1.4-2" {...S} /></>,
  code: <><path d="M8.5 7L4 12l4.5 5" {...S} /><path d="M15.5 7L20 12l-4.5 5" {...S} /></>,
  co_present: <><rect x="3.5" y="4.5" width="17" height="11" rx="1.6" {...S} /><path d="M12 15.5v2.5" {...S} /><circle cx="12" cy="8.6" r="1.5" {...S} /><path d="M9.4 12.8a2.7 2.7 0 0 1 5.2 0" {...S} /></>,
  info: <><circle cx="12" cy="12" r="8.6" {...S} /><path d="M12 11v5" {...S} />{dot(12, 8, 1.05)}</>,
  lightbulb: <><path d="M12 3.2a6 6 0 0 1 3.6 10.8c-.8.6-1.1 1.3-1.1 2.2h-5c0-.9-.3-1.6-1.1-2.2A6 6 0 0 1 12 3.2z" {...S} /><path d="M9.5 19.5h5M10.5 21.6h3" {...S} /></>,
  notifications: <><path d="M12 4a6 6 0 0 1 6 6c0 4 1.4 5.2 2 6.3H4c.6-1.1 2-2.3 2-6.3a6 6 0 0 1 6-6z" {...S} /><path d="M10.4 19.6a1.7 1.7 0 0 0 3.2 0" {...S} /></>,
  warning: <><path d="M12 4.2L2.8 19.8h18.4z" {...S} /><path d="M12 10v4" {...S} />{dot(12, 17, 1.05)}</>,

  /* ---------- устройства и сеть ---------- */
  router: <><rect x="4" y="13" width="16" height="6.5" rx="1.6" {...S} /><path d="M8 13V8.5M13 13V6" {...S} /><path d="M17 10.5c1.5-.7 2.3-2 2.3-3.7" {...S} strokeWidth={1.5} />{dot(7.5, 16.2, 1)}{dot(10.3, 16.2, 1)}</>,
  dns: <><rect x="4" y="4" width="16" height="6.4" rx="1.4" {...S} /><rect x="4" y="13.6" width="16" height="6.4" rx="1.4" {...S} />{dot(7, 7.2, 1)}{dot(7, 16.8, 1)}</>,
  terminal: <><rect x="3" y="4" width="18" height="16" rx="1.8" {...S} /><path d="M7 9l3 3-3 3M12.5 15.5H17" {...S} /></>,
  settings_ethernet: <><path d="M7 7l-5 5 5 5M17 7l5 5-5 5" {...S} />{dot(10, 12, 1.05)}{dot(12, 12, 1.05)}{dot(14, 12, 1.05)}</>,
  storage: <><rect x="4" y="4.5" width="16" height="4.2" rx="1.1" {...S} /><rect x="4" y="9.9" width="16" height="4.2" rx="1.1" {...S} /><rect x="4" y="15.3" width="16" height="4.2" rx="1.1" {...S} />{dot(7, 6.6, 0.95)}{dot(7, 12, 0.95)}{dot(7, 17.4, 0.95)}</>,
  cable: <><path d="M4.5 3.5v3.4M8.5 3.5v3.4" {...S} /><rect x="3" y="6.9" width="7" height="5.4" rx="1.2" {...S} /><path d="M10 9.6c3.4 0 3.6 4.8 7 4.8" {...S} /><rect x="14" y="11.7" width="7" height="5.4" rx="1.2" {...S} /><path d="M16.5 17.1v3.4M20.5 17.1v3.4" {...S} /></>,
  lan: <><rect x="9" y="3" width="6" height="5" rx="1.1" {...S} /><rect x="3" y="16" width="6" height="5" rx="1.1" {...S} /><rect x="15" y="16" width="6" height="5" rx="1.1" {...S} /><path d="M12 8v3.5M12 11.5H6V16M12 11.5h6V16" {...S} /></>,
  wifi: <><path d="M4 9.7a12.3 12.3 0 0 1 16 0" {...S} /><path d="M7 13.1a8 8 0 0 1 10 0" {...S} /><path d="M10 16.4a3.8 3.8 0 0 1 4 0" {...S} />{dot(12, 19.6, 1.25)}</>,
  security: <><path d="M12 3l7 2.7v5.5c0 4.6-2.9 7.9-7 9.8-4.1-1.9-7-5.2-7-9.8V5.7z" {...S} /><path d="M9.3 11.6l2 2 3.4-4.2" {...S} /></>,
  cloud: <path d="M7 18.5a4.4 4.4 0 0 1-.6-8.8 5.4 5.4 0 0 1 10.5-1.2 3.9 3.9 0 0 1 .6 10z" {...S} />,
  memory: <><rect x="7" y="7" width="10" height="10" rx="1.4" {...S} /><rect x="10.6" y="10.6" width="2.8" height="2.8" rx="0.5" {...S} /><path d="M9.3 7V4.2M12 7V4.2M14.7 7V4.2M9.3 19.8V17M12 19.8V17M14.7 19.8V17M7 9.3H4.2M7 12H4.2M7 14.7H4.2M19.8 9.3H17M19.8 12H17M19.8 14.7H17" {...S} /></>,
  monitor_heart: <><rect x="3" y="4.5" width="18" height="12.5" rx="1.6" {...S} /><path d="M9 20.5h6M12 17v3.5" {...S} /><path d="M6 10.8h2.6l1.4-2.6 2.2 5 1.4-2.4h4.4" {...S} /></>,
  desktop_windows: <><rect x="3" y="4.5" width="18" height="12" rx="1.6" {...S} /><path d="M12 16.5v3M8.8 19.5h6.4" {...S} /></>,
  inventory_2: <><rect x="3.5" y="4" width="17" height="5" rx="1.2" {...S} /><path d="M5 9v10a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19V9" {...S} /><path d="M10 13.5h4" {...S} /></>,
  hub: <><circle cx="12" cy="12" r="2.3" {...S} /><circle cx="4.6" cy="4.6" r="1.7" {...S} /><circle cx="19.4" cy="4.6" r="1.7" {...S} /><circle cx="4.6" cy="19.4" r="1.7" {...S} /><circle cx="19.4" cy="19.4" r="1.7" {...S} /><path d="M6 6l3.6 3.6M18 6l-3.6 3.6M6 18l3.6-3.6M18 18l-3.6-3.6" {...S} /></>,
  public: <><circle cx="12" cy="12" r="8.6" {...S} /><path d="M3.4 12h17.2" {...S} /><path d="M12 3.4c-4.7 4.9-4.7 12.3 0 17.2M12 3.4c4.7 4.9 4.7 12.3 0 17.2" {...S} strokeWidth={1.4} /></>,
  vpn_lock: <><rect x="5" y="10.5" width="14" height="9.5" rx="1.6" {...S} /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" {...S} /><circle cx="12" cy="14.7" r="1.4" {...S} /><path d="M12 16.1v1.6" {...S} /></>,
};

interface IcoProps {
  n: string;
  className?: string;
  style?: CSSProperties;
}

export default function Ico({ n, className, style }: IcoProps) {
  const glyph = PATHS[n] ?? PATHS.info;
  return (
    <svg
      viewBox="0 0 24 24"
      className={`sa-ico${className ? ` ${className}` : ""}`}
      style={style}
      aria-hidden="true"
      focusable="false"
    >
      {glyph}
    </svg>
  );
}
