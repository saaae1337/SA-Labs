"use client";

/* Лендинг SA Labs — фирменная структура «Workbench»,
   адаптированная под системных администраторов:
   герой с трёхплоскостным параллаксом → путь пакета (обработка на хопах) →
   волна иконок → возможности → роли → морф-блоки → релизы → follow →
   download → футер. */

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import Header from "./Header";
import ParticleField from "./ParticleField";
import Typed from "./Typed";
import Bouncers from "./Bouncers";
import PacketJourney from "./PacketJourney";
import Personas from "./Personas";
import Reveal from "./Reveal";
import Footer from "./Footer";
import { TerminalDemo, TraceDemo, MissionDemo, RackDemo } from "./MediaDemos";
import Ico from "./Ico";

/* ---------- карточка установки в download-секции ---------- */
const INSTALL_LINES: Array<[string, string]> = [
  ["1", "git clone https://github.com/saaae1337/SA-Labs.git"],
  ["2", "cd SA-Labs"],
  ["3", "npm install"],
  ["4", "npm run dev"],
];

function InstallCard() {
  const [copied, setCopied] = useState(false);
  const cmd = INSTALL_LINES.map(([, c]) => c).join("\n");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(cmd);
    } catch {
      /* clipboard недоступен — не страшно */
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
  };
  return (
    <div className="sa-install-card">
      <div className="sa-install-head">
        <span>bash · установка за минуту</span>
        <button type="button" className="sa-install-copy" onClick={copy}>
          <Ico n={copied ? "check" : "content_copy"} />
          {copied ? "Скопировано" : "Копировать"}
        </button>
      </div>
      {INSTALL_LINES.map(([no, line]) => (
        <div className="sa-install-line" key={no}>
          <span className="no">{no}</span>
          <span>
            {line.startsWith("git") ? (
              <>
                <b>git clone</b>
                {line.slice("git clone".length)}
              </>
            ) : line.startsWith("npm run") ? (
              <>
                <b>npm run</b>
                {line.slice("npm run".length)}
              </>
            ) : (
              line
            )}
          </span>
        </div>
      ))}
      <div className="sa-install-foot">http://localhost:3000 — лендинг, документация и симулятор</div>
    </div>
  );
}

/* ---------- контекстное меню логотипа (easter egg SA) ---------- */
function LogoContextMenu() {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="32" viewBox="0 0 120 32"><text x="4" y="23" font-family="Onest, sans-serif" font-size="20" font-weight="600" fill="#131820">SA Labs</text></svg>`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(svg);
    } catch {
      /* noop */
    }
    setCopied(true);
    setTimeout(() => setOpen(false), 900);
  };
  return (
    <div className="sa-logo-ctx-wrap" onContextMenu={(e) => e.preventDefault()}>
      {open && (
        <div className="sa-logo-ctx" role="menu">
          <button type="button" role="menuitem" onClick={copy}>
            <Ico n="content_copy" />
            <span>Скопировать SVG</span>
            <span className={`sa-logo-ctx-status${copied ? " show" : ""}`}>Готово!</span>
          </button>
          <div className="sa-logo-ctx-divider" />
          <a role="menuitem" href="https://github.com/saaae1337/SA-Labs" target="_blank" rel="noopener noreferrer">
            <Ico n="code" />
            <span>Исходный код</span>
          </a>
        </div>
      )}
      <button
        type="button"
        className="sa-hero-logo"
        aria-label="SA Labs"
        onClick={(e) => {
          if (e.nativeEvent.button === 0 && open) setOpen(false);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setOpen(true);
        }}
      >
        <span className="sa-hero-logo-mark">SA</span>
        SA&nbsp;Labs
      </button>
    </div>
  );
}

/* ---------- данные секций ---------- */

const HERO_STATS = [
  { v: "268", l: "автотестов DES-ядра" },
  { v: "34", l: "миссии в 13 лабораториях" },
  { v: "19", l: "типов кабелей и разъёмов" },
  { v: "7", l: "CLI-диалектов устройств" },
];

const FEATURES = [
  {
    id: "physical",
    title: "Физическая топология",
    desc: "Города → здания → стойки 42U → передние панели с LED. Клик по порту показывает, куда воткнут кабель и где его дальний конец.",
    media: "rack",
  },
  {
    id: "cli",
    title: "Живой CLI",
    desc: "Cisco IOS 15.x с режимами и сокращениями, RouterOS 7, iproute2, PowerShell, Proxmox qm/pct. Команда напечатана — значит, выполнена.",
    media: "term",
  },
  {
    id: "trace",
    title: "Трассировка пакета от и до",
    desc: "Пакет летит по настоящим кабелям: ARP, решение L2/L3, NAT, ACL — с обработкой на каждом хопе и вердиктом «прошёл от и до».",
    media: "trace",
  },
  {
    id: "labs",
    title: "Лаборатории с автопроверкой",
    desc: "34 миссии в 13 лабораториях: автогрейдер по конечному состоянию, экзамен с таймером, снимки с диффом и откатом.",
    media: "mission",
  },
];

const RELEASES = [
  {
    tag: "Продукт",
    date: "17 дек 2026",
    title: "Proxmox VE от входа до noVNC-консоли",
    desc: "Веб-интерфейс на :8006, дерево ресурсов, мастера VM/CT, shell внутри гостя.",
    icon: "dns",
  },
  {
    tag: "CLI",
    date: "v7.0",
    title: "Windows Server 2022, RDP и кабельный цех",
    desc: "Установка ОС на голое железо, PowerShell и netsh, mstsc-сессия; 19 кабелей с разъёмами.",
    icon: "terminal",
  },
  {
    tag: "Роутеры",
    date: "v5.0",
    title: "MikroTik hEX и OpenWrt 23.05",
    desc: "Аутентичный RouterOS 7: дерево меню, NAT, /export, WebFig. OpenWrt: uci, LuCI на :80.",
    icon: "router",
  },
  {
    tag: "Инфраструктура",
    date: "v0.1713",
    title: "CI и ядро под наблюдением",
    desc: "GitHub Actions: typecheck → 268 проверок DES-ядра → production-build на каждый push.",
    icon: "hub",
  },
];

const FOLLOW_CHIPS = ["Все обновления", "Ядро", "Лаборатории", "CLI"];

export default function Landing() {
  const heroRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const nearRef = useRef<HTMLDivElement>(null);
  const particlesRef = useRef<HTMLDivElement>(null);
  const [followChip, setFollowChip] = useState(FOLLOW_CHIPS[0]);

  /* трёхплоскостной параллакс героя (по мотивам multi-plane 2.5D):
     частицы (дальняя) едут вверх медленно, контент (средняя) — быстрее,
     передний план с кабелями — вниз, навстречу. Плюс лёгкий сдвиг всех
     трёх плоскостей за указателем в противофазе. Скролл и указатель —
     чистые функции прогресса; на таче и reduced-motion — только скролл. */
  useEffect(() => {
    const hero = heroRef.current;
    const content = contentRef.current;
    const near = nearRef.current;
    const particles = particlesRef.current;
    if (!hero || !content) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    let raf = 0;
    let tick = 0;
    let sy = window.scrollY;
    let tx = 0, ty = 0;
    let px = 0, py = 0;

    const apply = () => {
      raf = 0;
      const y = Math.min(sy, 900);
      content.style.transform = `translate3d(${(px * 6).toFixed(2)}px, ${(y * -0.12 + py * 4).toFixed(2)}px, 0)`;
      content.style.opacity = String(Math.max(0, 1 - y / 620));
      if (near) near.style.transform = `translate3d(${(px * -18).toFixed(2)}px, ${(y * 0.16 + py * -8).toFixed(2)}px, 0)`;
      if (particles) particles.style.transform = `translate3d(0, ${(y * 0.05).toFixed(2)}px, 0) scale(1.05)`;
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(apply);
    };
    const onScroll = () => {
      sy = window.scrollY;
      kick();
    };
    const onMove = (e: PointerEvent) => {
      if (coarse || e.pointerType !== "mouse") return;
      const r = hero.getBoundingClientRect();
      tx = ((e.clientX - r.left) / r.width) * 2 - 1;
      ty = ((e.clientY - r.top) / r.height) * 2 - 1;
    };
    /* плавное догоняние указателя — без рывков */
    const loop = () => {
      px += (tx - px) * 0.07;
      py += (ty - py) * 0.07;
      if (Math.abs(tx - px) > 0.001 || Math.abs(ty - py) > 0.001) kick();
      tick = requestAnimationFrame(loop);
    };
    apply();
    tick = requestAnimationFrame(loop);
    window.addEventListener("scroll", onScroll, { passive: true });
    hero.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      cancelAnimationFrame(tick);
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      hero.removeEventListener("pointermove", onMove);
    };
  }, []);

  /* скролл-параллакс всей страницы: элементы с data-para="±0.06…0.18"
     дрейфуют по вертикали со своей скоростью относительно центра экрана.
     Позиции меряются один раз (без пересчёта на каждый кадр), transform
     пишется только в rAF. Тач не отключаем — эффект безобиден и на таче. */
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const els = Array.from(document.querySelectorAll<HTMLElement>(".sa [data-para]"));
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
        return { el, speed: parseFloat(el.dataset.para || "0.1"), center: r.top + window.scrollY + r.height / 2 };
      });
      if (!raf) raf = requestAnimationFrame(apply);
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(apply); };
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

  return (
    <div className="sa">
      {/* без JS reveal-блоки не прячем */}
      <noscript>
        <style>{"\n.sa-reveal{opacity:1!important;transform:none!important}\n      "}</style>
      </noscript>
      <Header />

      {/* ================= HERO ================= */}
      <section className="sa-hero" id="top" ref={heroRef}>
        <div className="sa-hero-particles" ref={particlesRef}>
          <ParticleField
            density={11}
            particleScale={1.5}
            ringRadius={0.24}
            ringWidth={0.006}
            ringWidth2={0.1}
            ringDisplacement={0.55}
          />
        </div>
        {/* передний план: кабели и джеки — третья плоскость глубины */}
        <div className="sa-hero-near" ref={nearRef} aria-hidden="true">
          <svg viewBox="0 0 1440 560" preserveAspectRatio="xMidYMax slice" fill="none">
            <path d="M-80,470 C 260,420 460,505 760,462 S 1200,395 1520,455" stroke="rgba(11,125,103,0.14)" strokeWidth="2.5" />
            <path d="M-80,515 C 320,478 600,545 900,505 S 1280,455 1520,515" stroke="rgba(19,24,32,0.08)" strokeWidth="2" />
            <path d="M-80,425 C 240,368 540,455 840,415 S 1250,352 1520,412" stroke="rgba(83,199,174,0.18)" strokeWidth="1.6" strokeDasharray="3 12" />
            <g stroke="rgba(19,24,32,0.12)" strokeWidth="1.5">
              <rect x="200" y="440" width="30" height="20" rx="5" />
              <rect x="1150" y="402" width="30" height="20" rx="5" />
              <rect x="640" y="480" width="24" height="16" rx="4" />
            </g>
            <circle cx="470" cy="470" r="4.5" fill="rgba(11,125,103,0.22)" />
            <circle cx="1010" cy="428" r="4.5" fill="rgba(229,72,77,0.18)" />
            <circle cx="820" cy="487" r="3.5" fill="rgba(19,24,32,0.15)" />
          </svg>
        </div>
        <div className="sa-hero-content" ref={contentRef}>
          <LogoContextMenu />
          <Typed
            as="h1"
            text="Соберите сеть руками — от кабеля до продакшена"
            speed={26}
            className="sa-hero-h1"
          />
          <div className="sa-hero-cta">
            <Link href="/app" className="sa-btn sa-btn--secondary">
              Открыть симулятор
            </Link>
            <a
              href="https://github.com/saaae1337/SA-Labs"
              target="_blank"
              rel="noopener noreferrer"
              className="sa-btn sa-btn--primary"
            >
              GitHub
              <Ico n="arrow_outward" />
            </a>
          </div>
          <Link href="/documentation" className="sa-hero-banner">
            <span className="sa-hero-banner-icos" aria-hidden="true">
              <Ico n="terminal" className="ico-blue" />
              <Ico n="lan" className="ico-green" />
            </span>
            <span className="sa-hero-banner-text">
              <b>Готовые лаборатории</b> с автопроверкой
            </span>
            <Ico n="arrow_forward" className="sa-hero-banner-go" />
          </Link>
          <div className="sa-hero-stats" aria-label="SA Labs в цифрах">
            {HERO_STATS.map((s) => (
              <div className="sa-hero-stat" key={s.l}>
                <b>{s.v}</b>
                <span>{s.l}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ================= ПУТЬ ПАКЕТА (живой разбор обработки) ================= */}
      <section className="sa-demo">
        <div className="sa-container">
          <PacketJourney />
        </div>
      </section>

      {/* ================= AGENT-FIRST (волна иконок) ================= */}
      <section className="sa-agentfirst">
        <Bouncers />
        <div className="sa-container">
          <Typed
            as="p"
            className="sa-h3 sa-agentfirst-text"
            text="Инженерный тренажёр: вы собираете сеть руками — и отвечаете за каждый пакет."
            speed={17}
            cursorPersists
          />
        </div>
      </section>

      {/* ================= FEATURES ================= */}
      <section className="sa-features" id="features">
        {/* параллакс-декор: пунктирный «кабель» и тёплое свечение */}
        <div className="sa-deco sa-features-wire" data-para="-0.08" aria-hidden="true">
          <svg viewBox="0 0 1200 200" fill="none" preserveAspectRatio="none">
            <path d="M-40,150 C 200,60 420,190 640,110 S 1000,40 1240,120" stroke="rgba(11,125,103,0.1)" strokeWidth="1.6" strokeDasharray="2 14" />
          </svg>
        </div>
        <div className="sa-deco sa-features-glow" data-para="0.12" aria-hidden="true" />
        <div className="sa-container">
          <div className="sa-section-head">
            <p className="sa-eyebrow">Возможности</p>
            <h2 className="sa-h2">Всё, что делает сисадмин, — в одном стенде</h2>
          </div>
          <div className="sa-feature-list">
            {FEATURES.map((f, i) => (
              <Reveal className="sa-feature-reveal" key={f.id}>
                <div className="sa-feature" data-side={i % 2 ? "right" : "left"}>
                  <div className="sa-feature-copy">
                    <h3 className="sa-h4 sa-feature-title">
                      <span className="sa-feature-no">0{i + 1}</span>
                      {f.title}
                    </h3>
                    <p className="sa-body muted">{f.desc}</p>
                  </div>
                  <div className="sa-feature-media">
                    {f.media === "rack" && <RackDemo />}
                    {f.media === "term" && <TerminalDemo />}
                    {f.media === "trace" && <TraceDemo />}
                    {f.media === "mission" && <MissionDemo />}
                  </div>
                </div>
              </Reveal>
            ))}
            <div className="sa-feature-cta">
              <Link href="/app" className="sa-btn sa-btn--primary">
                Открыть симулятор
              </Link>
              <Link href="/documentation" className="sa-btn sa-btn--secondary">
                Начать с документации
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ================= ДЛЯ КОГО (карточки ролей) ================= */}
      {/* декор ролей: точечная сетка на параллаксе */}
      <Personas />

      {/* ================= SOLUTIONS (морф-частицы) ================= */}
      <section className="sa-solutions">
        <div className="sa-container">
          <Reveal>
          <div className="sa-solution sa-solution--flip">
            <div className="sa-solution-bg left">
              <ParticleField
                density={950}
                particleScale={0.58}
                glyph="server"
                glyphZoom={2.5}
                ringRadius={0.24}
                ringWidth2={0.12}
                ringDisplacement={0.3}
                colors={[0x454b57, 0x0b7d67, 0x53c7ae]}
              />
            </div>
            <div className="sa-solution-content">
              <p className="sa-small muted">Бесплатно · open source · MIT</p>
              <p className="sa-h4">Для инженеров</p>
              <p className="sa-h3 sub">Поднимите свою лабораторию</p>
              <Link href="/app" className="sa-btn sa-btn--primary">
                Открыть симулятор
              </Link>
            </div>
          </div>
          </Reveal>
          <Reveal>
          <div className="sa-solution">
            <div className="sa-solution-bg right">
              <ParticleField
                density={950}
                particleScale={0.58}
                glyph="cube"
                glyphZoom={2.5}
                ringRadius={0.24}
                ringWidth2={0.12}
                ringDisplacement={0.3}
                colors={[0x454b57, 0xf5b81c, 0x148a50]}
              />
            </div>
            <div className="sa-solution-content">
              <p className="sa-small muted">Лаборатории и автогрейдер включены</p>
              <p className="sa-h4">Для классов</p>
              <p className="sa-h3 sub">Вся аудитория — за одним стендом</p>
              <Link href="/documentation" className="sa-btn sa-btn--secondary">
                Методика в документации
              </Link>
            </div>
          </div>
          </Reveal>
        </div>
      </section>

      {/* ================= RELEASES (блог-карточки) ================= */}
      <section className="sa-releases" id="releases">
        <div className="sa-deco sa-releases-glow-l" data-para="-0.1" aria-hidden="true" />
        <div className="sa-deco sa-releases-glow-r" data-para="0.14" aria-hidden="true" />
        <div className="sa-container">
          <div className="sa-section-head-row">
            <div className="sa-section-head">
              <p className="sa-eyebrow">Релизы</p>
              <h2 className="sa-h2">Что нового</h2>
            </div>
            <a
              className="sa-link"
              href="https://github.com/saaae1337/SA-Labs/blob/main/CHANGELOG.md"
              target="_blank"
              rel="noopener noreferrer"
            >
              Весь changelog
              <Ico n="arrow_outward" />
            </a>
          </div>
          <div className="sa-release-grid">
            {RELEASES.map((r, i) => (
              <Reveal key={r.title} delay={i * 90}>
              <a
                className="sa-release-card"
                href="https://github.com/saaae1337/SA-Labs/blob/main/CHANGELOG.md"
                target="_blank"
                rel="noopener noreferrer"
              >
                <span className="sa-release-cover" data-tag={r.tag} aria-hidden="true">
                  <Ico n={r.icon} className="sa-release-cover-ico" />
                </span>
                <span className="sa-release-meta">
                  <span className="sa-chip">{r.tag}</span>
                  <time>{r.date}</time>
                </span>
                <span className="sa-release-title">{r.title}</span>
                <span className="sa-release-desc">{r.desc}</span>
              </a>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ================= FOLLOW (newsletter-аналог) ================= */}
      <section className="sa-follow">
        <div className="sa-container">
          <Reveal>
          <div className="sa-follow-box">
            <p className="sa-eyebrow">Не пропустить</p>
            <h2 className="sa-h4">Будьте в курсе релизов SA Labs</h2>
            <div className="sa-follow-chips" role="group" aria-label="Темы обновлений">
              {FOLLOW_CHIPS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`sa-follow-chip${followChip === c ? " on" : ""}`}
                  onClick={() => setFollowChip(c)}
                >
                  {followChip === c && <Ico n="check" />}
                  {c}
                </button>
              ))}
            </div>
            <a
              className="sa-follow-input"
              href="https://github.com/saaae1337/SA-Labs/releases"
              target="_blank"
              rel="noopener noreferrer"
            >
              <span className="sa-follow-url">github.com/saaae1337/SA-Labs/releases</span>
              <span className="sa-follow-btn">
                Watch
                <Ico n="notifications" />
              </span>
            </a>
          </div>
          </Reveal>
        </div>
      </section>

      {/* ================= DOWNLOAD (тёмная секция с частицами) ================= */}
      <section className="sa-download">
        <div className="sa-download-bg">
          <ParticleField
            dark
            density={220}
            particleScale={0.65}
            ringRadius={0.2}
            ringWidth={0.15}
            ringWidth2={0.05}
            ringDisplacement={0.23}
          />
        </div>
        <div className="sa-download-content">
          <div className="sa-download-left">
            <Typed as="h2" className="sa-h2" text="Запустите SA Labs локально" cursorPersists />
            <div className="sa-download-cta">
              <Link href="/app" className="sa-btn sa-btn--primary-inverse">
                Открыть симулятор
              </Link>
            </div>
          </div>
          <InstallCard />
        </div>
      </section>

      {/* ================= FOOTER ================= */}
      <Footer />
    </div>
  );
}
