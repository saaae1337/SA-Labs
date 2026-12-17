"use client";

/* Печатающийся текст с блочным курсором — как data-typed-header на antigravity.google.
   Символы разбиты на слова/буквы, курсор «едет» за печатью, в конце мигает.
   Стартует при появлении в вьюпорте (top 55%), поддерживает reduced-motion. */

import { useEffect, useRef, useState } from "react";

interface TypedProps {
  text: string;
  as?: "h1" | "h2" | "p" | "span";
  className?: string;
  /** скорость печати, мс на символ */
  speed?: number;
  /** задержка старта, мс */
  delay?: number;
  /** курсор остаётся мигать после печати */
  cursorPersists?: boolean;
}

export default function Typed({
  text,
  as = "span",
  className,
  speed = 22,
  delay = 0,
  cursorPersists = false,
}: TypedProps) {
  const ref = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  const [shown, setShown] = useState(0);
  const [blink, setBlink] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: "-8% 0px -20% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShown(text.length);
      setDone(true);
      setBlink(true);
      return;
    }
    let i = 0;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      i += 1;
      setShown(i);
      if (i < text.length) {
        timer = setTimeout(tick, speed + Math.random() * speed * 0.7);
      } else {
        setDone(true);
        setBlink(true);
      }
    };
    timer = setTimeout(tick, delay);
    return () => clearTimeout(timer);
  }, [visible, text, speed, delay]);

  useEffect(() => {
    if (!done || cursorPersists) return;
    const h = setTimeout(() => setBlink(false), 1400);
    return () => clearTimeout(h);
  }, [done, cursorPersists]);

  const Tag = as as "h1";
  const words = text.split(" ");

  return (
    <Tag ref={ref as never} className={`agy-typed ${className ?? ""}`} aria-label={text}>
      <span aria-hidden="true" className="agy-typed-content">
        {words.map((word, wi) => {
          const startIdx = words.slice(0, wi).join(" ").length + (wi > 0 ? 1 : 0);
          return (
            <span key={wi}>
              <span className="agy-word">
                {Array.from(word).map((ch, ci) => {
                  const idx = startIdx + ci;
                  const on = idx < shown;
                  return (
                    <span key={ci} className={`agy-char${on ? " on" : ""}`}>
                      {ch}
                    </span>
                  );
                })}
              </span>
              {/* обычный пробел вне nowrap-слова — строка может переноситься */}
              {wi < words.length - 1 && (
                <span className={`agy-char${startIdx + word.length < shown ? " on" : ""}`}> </span>
              )}
            </span>
          );
        })}
        <span className={`agy-caret${blink ? " blink" : ""}${shown === 0 ? " lead" : ""}`} />
      </span>
    </Tag>
  );
}
