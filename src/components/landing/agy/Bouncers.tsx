"use client";

/* «Пружинки» — волна иконок как data-bouncer-list на antigravity.google:
   ряд системных иконок идёт синусоидой (y = sin((x+phase)/w·2π)·35),
   ряд медленно уплывает влево при скролле, стартует при входе в вьюпорт. */

import { useEffect, useRef } from "react";

const ICONS = [
  "router",
  "dns",
  "terminal",
  "settings_ethernet",
  "storage",
  "cable",
  "lan",
  "wifi",
  "security",
  "cloud",
  "memory",
  "monitor_heart",
  "power",
  "vpn_lock",
  "bolt",
  "hub",
  "desktop_windows",
  "inventory_2",
];

export default function Bouncers() {
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const items = Array.from(list.querySelectorAll<HTMLElement>(".agy-bouncer"));
    if (items.length === 0) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    let raf = 0;
    let phase = 0;
    let driftX = 0;
    let driftTarget = 0;
    let active = false;
    let last = performance.now();

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!active) return;
      const w = window.innerWidth || 1200;
      phase += (dt * w) / 7;
      driftX += (driftTarget - driftX) * 0.08;
      list.style.transform = `translateX(${driftX}px)`;
      for (let i = 0; i < items.length; i++) {
        const el = items[i];
        const cx = (el.offsetLeft + el.offsetWidth / 2 + phase + driftX) / w;
        const y = Math.sin(cx * Math.PI * 2) * 35;
        el.style.transform = `translateY(${y.toFixed(2)}px)`;
      }
    };

    const onScroll = () => {
      const rect = list.getBoundingClientRect();
      const total = window.innerHeight + rect.height;
      const p = Math.min(1, Math.max(0, (window.innerHeight - rect.top) / total));
      driftTarget = -p * 250;
    };

    const io = new IntersectionObserver(
      (entries) => {
        active = entries[0]?.isIntersecting ?? false;
        if (active) last = performance.now();
      },
      { threshold: 0.05 },
    );
    io.observe(list);

    window.addEventListener("scroll", onScroll, { passive: true });
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  return (
    <ul className="agy-bouncers" ref={listRef} aria-hidden="true">
      {ICONS.map((icon) => (
        <li key={icon} className="agy-bouncer">
          <span className="material-symbols-rounded">{icon}</span>
        </li>
      ))}
    </ul>
  );
}
