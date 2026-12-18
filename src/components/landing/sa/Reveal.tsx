"use client";

/* Появление секций при скролле (IntersectionObserver + каскадные задержки):
   блок «всплывает» из-под нижней границы однажды, с мягким easing и
   задержкой --d для каскада в сетках. Поддерживает reduced-motion. */

import { useEffect, useRef, useState, type ReactNode } from "react";

interface RevealProps {
  children: ReactNode;
  className?: string;
  /** задержка каскада, мс */
  delay?: number;
  /** идентификатор для якорей */
  id?: string;
}

export default function Reveal({ children, className, delay = 0, id }: RevealProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setInView(true);
      return;
    }
    /* блок уже выше вьюпорта (восстановление скролла после перезагрузки) —
       показываем сразу, иначе он останется невидимым до прокрутки вверх */
    if (el.getBoundingClientRect().top < 0) {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setInView(true);
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -12% 0px", threshold: 0.05 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      id={id}
      className={`sa-reveal${inView ? " is-in" : ""}${className ? ` ${className}` : ""}`}
      style={delay ? ({ ["--d" as string]: `${delay}ms` } as React.CSSProperties) : undefined}
    >
      {children}
    </div>
  );
}
