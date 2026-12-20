"use client";

/* Слайдер кейсов — фирменный карусельный блок:
   три больших слайда, типированный заголовок поверх, кастомный курсор
   «Открыть →», drag + стрелки, копирайт справа со ссылками. */

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Typed from "./Typed";
import Reveal from "./Reveal";

const SLIDES = [
  {
    id: "sysadmin",
    title: "Сисадмин",
    tags: ["VLAN", "DHCP", "NAT"],
    copy: "Домашняя и офисная сеть как в жизни: VLAN на доступных коммутаторах, DHCP-аренды, masquerade на gw-01 и честный «порт закрыт», когда служба не слушает.",
    scene: "office",
  },
  {
    id: "neteng",
    title: "Сетевой инженер",
    tags: ["OSPF", "STP", "ACL"],
    copy: "OSPF: hello-пакеты, смежности, лавина LSDB и SPF-Дейкстра — с show ip ospf neighbor/database. STP с таймерами и ACL standard/extended на реальном потоке кадров.",
    scene: "ospf",
  },
  {
    id: "teacher",
    title: "Преподаватель",
    tags: ["34 миссии", "экзамен", "автогрейдер"],
    copy: "34 миссии в 13 лабораториях с автопроверкой конечного состояния сети: режим экзамена с таймером, генератор неисправностей, снимки с диффом и откатом.",
    scene: "class",
  },
];

/* мини-сцены слайдов (чистый CSS/DOM, без картинок) */
function Scene({ kind }: { kind: string }) {
  if (kind === "office") {
    return (
      <div className="sa-scene sa-scene--office">
        <div className="sa-scene-row">
          <span className="sa-node is-pc">
            <i className="material-symbols-rounded">desktop_windows</i>pc-01
          </span>
          <span className="sa-node is-pc">
            <i className="material-symbols-rounded">desktop_windows</i>pc-02
          </span>
          <span className="sa-node is-pc">
            <i className="material-symbols-rounded">print</i>prn-01
          </span>
        </div>
        <span className="sa-link-v" />
        <span className="sa-node is-sw">
          <i className="material-symbols-rounded">lan</i>sw-office
        </span>
        <span className="sa-link-v" />
        <div className="sa-scene-row">
          <span className="sa-node is-gw">
            <i className="material-symbols-rounded">router</i>gw-01
          </span>
          <span className="sa-node is-nas">
            <i className="material-symbols-rounded">storage</i>nas-01
          </span>
        </div>
        <span className="sa-packet p1" />
        <span className="sa-packet p2" />
      </div>
    );
  }
  if (kind === "ospf") {
    return (
      <div className="sa-scene sa-scene--ospf">
        <span className="sa-node is-gw n1">
          <i className="material-symbols-rounded">router</i>r1
        </span>
        <span className="sa-node is-gw n2">
          <i className="material-symbols-rounded">router</i>r2
        </span>
        <span className="sa-node is-gw n3">
          <i className="material-symbols-rounded">router</i>r3
        </span>
        <svg className="sa-ospf-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path d="M30,28 L70,32" />
          <path d="M70,32 L48,76" />
          <path d="M48,76 L30,28" />
        </svg>
        <span className="sa-hello h1">hello</span>
        <span className="sa-hello h2">LSA</span>
        <span className="sa-hello h3">hello</span>
        <div className="sa-ospf-card">
          <p>show ip ospf neighbor</p>
          <p>
            r2 · FULL/BDR <i>· r3 · FULL</i>
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="sa-scene sa-scene--class">
      <div className="sa-class-grid">
        {Array.from({ length: 6 }).map((_, i) => (
          <span key={i} className={`sa-node is-pc ${i < 4 ? "ok" : ""}`}>
            <i className="material-symbols-rounded">{i < 4 ? "check_circle" : "desktop_windows"}</i>
            student-{String(i + 1).padStart(2, "0")}
          </span>
        ))}
      </div>
      <div className="sa-class-console">
        <span className="sa-node is-gw">
          <i className="material-symbols-rounded">co_present</i>преподаватель
        </span>
        <span className="sa-chip sa-chip--accent">экзамен · 45:00</span>
      </div>
    </div>
  );
}

export default function UseCaseSlider() {
  const [idx, setIdx] = useState(0);
  const dragRef = useRef<{ startX: number; active: boolean } | null>(null);
  const movedRef = useRef(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  /* кастомный курсор: позиция живёт в рефах и пишется напрямую в style —
     ре-рендер слайдера на каждое движение мыши «дёргал» все три сцены */
  const cursorRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const targetRef = useRef({ x: 0, y: 0 });
  const posRef = useRef({ x: 0, y: 0 });
  const rafRef = useRef(0);
  const idxRef = useRef(0);
  idxRef.current = idx;

  /* плавное следование с lerp — курсор-кружок */
  useEffect(() => {
    const tick = () => {
      const p = posRef.current;
      const t = targetRef.current;
      const dx = t.x - p.x;
      const dy = t.y - p.y;
      if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) {
        p.x += dx * 0.18;
        p.y += dy * 0.18;
        const el = cursorRef.current;
        if (el) el.style.transform = `translate(${p.x - 44}px, ${p.y - 44}px)`;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, []);

  const go = useCallback((i: number) => setIdx(Math.max(0, Math.min(SLIDES.length - 1, i))), []);

  const onPointerDown = (e: React.PointerEvent) => {
    dragRef.current = { startX: e.clientX, active: true };
    movedRef.current = 0;
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag?.active) return;
    const dx = e.clientX - drag.startX;
    movedRef.current = Math.abs(dx);
    if (movedRef.current > 56) go(idx + (dx < 0 ? 1 : -1));
  };

  /* клик по активному слайду открывает симулятор;
     клик по соседнему листает к нему. Перетаскивание кликом не считается. */
  const onSlideClick = (i: number) => {
    if (movedRef.current > 6) return;
    if (i === idx) router.push("/app");
    else go(i);
  };

  /* курсор виден только над медиа слайдов: над активным — «Открыть»
     (клик ведёт в симулятор), над соседним — «Листнуть» (клик листает) */
  const onPointerMove = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return;
    targetRef.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    const el = cursorRef.current;
    if (!el) return;
    const media = (e.target as HTMLElement | null)?.closest?.(".sa-slide-media");
    const slideEl = media?.closest(".sa-slide");
    if (media && slideEl) {
      const i = Array.prototype.indexOf.call(slideEl.parentElement?.children ?? [], slideEl);
      if (labelRef.current) labelRef.current.textContent = i === idxRef.current ? "Открыть" : "Листнуть";
      /* первое появление — сразу под курсором, без прилёта из угла */
      if (!el.classList.contains("show")) {
        posRef.current = { ...targetRef.current };
        el.style.transform = `translate(${targetRef.current.x - 44}px, ${targetRef.current.y - 44}px)`;
      }
      el.classList.add("show");
    } else {
      el.classList.remove("show");
    }
  };
  const onPointerLeave = () => {
    cursorRef.current?.classList.remove("show");
  };

  return (
    <div className="sa-usecases" id="cases">
      <div className="sa-container">
        <Reveal>
        <div className="sa-usecases-head">
          <h2 className="sa-h4">
            <span>Построен для практиков</span>
            <span className="muted">сисадмин · сетевой инженер · преподаватель</span>
          </h2>
          <p className="sa-body muted">
            SA Labs доверяют там, где важна правда о сети: каждый работает в своём сценарии,
            а пакет всегда считается по-настоящему — по таблицам, TTL и таймерам.
          </p>
        </div>
        </Reveal>

        <div
          className="sa-slider"
          ref={rootRef}
          onPointerMove={onPointerMove}
          onPointerLeave={onPointerLeave}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
        >
          <div className="sa-slider-track" style={{ transform: `translateX(-${(idx * 100) / SLIDES.length}%)`, ["--n" as string]: SLIDES.length }}>
            {SLIDES.map((s, i) => (
              <div key={s.id} className={`sa-slide${i === idx ? " is-active" : ""}`}>
                <div
                  className="sa-slide-media"
                  role={i === idx ? "link" : "button"}
                  tabIndex={0}
                  aria-label={i === idx ? "Открыть симулятор" : `Показать кейс: ${s.title}`}
                  onClick={() => onSlideClick(i)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSlideClick(i);
                    } else if (e.key === "ArrowRight") {
                      e.preventDefault();
                      go(i + 1);
                    } else if (e.key === "ArrowLeft") {
                      e.preventDefault();
                      go(i - 1);
                    }
                  }}
                >
                  <Scene kind={s.scene} />
                </div>
                <div className="sa-slide-overlay">
                  <span className="sa-slide-tags">
                    {s.tags.map((t) => (
                      <span key={t} className="sa-chip">
                        {t}
                      </span>
                    ))}
                  </span>
                  <Typed text={s.title} className="sa-h4" cursorPersists />
                </div>
              </div>
            ))}
          </div>

          <div ref={cursorRef} className="sa-slider-cursor" aria-hidden="true">
            <span className="material-symbols-rounded">north_east</span>
            <span ref={labelRef}>Открыть</span>
          </div>

          <div className="sa-slider-nav">
            <button type="button" onClick={() => go(idx - 1)} disabled={idx === 0} aria-label="Предыдущий кейс">
              <span className="material-symbols-rounded">arrow_back</span>
            </button>
            <span className="sa-slider-count">
              {idx + 1} / {SLIDES.length}
            </span>
            <button type="button" onClick={() => go(idx + 1)} disabled={idx === SLIDES.length - 1} aria-label="Следующий кейс">
              <span className="material-symbols-rounded">arrow_forward</span>
            </button>
          </div>
        </div>

        <div className="sa-slider-copy">
          <strong className="sa-slider-copy-role">{SLIDES[idx].title}</strong>
          <p className="sa-body">{SLIDES[idx].copy}</p>
          <div className="sa-slider-links">
            <Link href="/app" className="sa-btn sa-btn--primary">
              Открыть лабу
            </Link>
            <Link href="/documentation" className="sa-link">
              Документация
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
