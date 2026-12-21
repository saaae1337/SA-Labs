"use client";

/* Общий скролл-параллакс для страниц SA Labs: элементы с атрибутом
   data-para="±0.06…0.18" дрейфуют по вертикали со своей скоростью
   относительно центра экрана. Позиции меряются один раз (на монтирование,
   через 500 мс после шрифтов и на resize), transform пишется только в rAF.
   reduced-motion — эффект полностью отключается. */

import { useEffect } from "react";

export default function usePageParallax() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const els = Array.from(document.querySelectorAll<HTMLElement>("[data-para]"));
    if (!els.length) return;
    let raf = 0;
    let metas: { el: HTMLElement; speed: number; center: number }[] = [];
    const apply = () => {
      raf = 0;
      const mid = window.scrollY + window.innerHeight / 2;
      for (const m of metas) {
        const d = (mid - m.center) * m.speed;
        m.el.style.transform = `translate3d(0, ${d.toFixed(1)}px, 0)`;
      }
    };
    const measure = () => {
      for (const el of els) el.style.transform = "";
      metas = els.map((el) => {
        const r = el.getBoundingClientRect();
        return {
          el,
          speed: parseFloat(el.dataset.para || "0.1"),
          center: r.top + window.scrollY + r.height / 2,
        };
      });
      if (!raf) raf = requestAnimationFrame(apply);
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(apply);
    };
    measure();
    const t = window.setTimeout(measure, 500);
    window.addEventListener("scroll", kick, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t);
      window.removeEventListener("scroll", kick);
      window.removeEventListener("resize", measure);
    };
  }, []);
}
