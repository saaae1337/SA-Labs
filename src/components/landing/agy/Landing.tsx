"use client";

/* Лендинг SA Labs — реплика структуры antigravity.google 1:1,
   адаптированная под системных администраторов:
   hero-частицы → демо-стенд → волна иконок → возможности → кейсы →
   морф-блоки → релизы → follow → download → футер. */

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import Header from "./Header";
import ParticleField from "./ParticleField";
import Typed from "./Typed";
import Bouncers from "./Bouncers";
import TopologyDemo from "./TopologyDemo";
import UseCaseSlider from "./UseCaseSlider";
import { TerminalDemo, TraceDemo, MissionDemo, RackDemo } from "./MediaDemos";

/* ---------- кнопка «скопировать git clone’» ---------- */
function CloneButton() {
  const [copied, setCopied] = useState(false);
  const cmd = "git clone https://github.com/saaae1337/SA-Labs.git";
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
    <button type="button" className="agy-btn agy-btn--secondary-inverse" onClick={copy}>
      <span className="material-symbols-rounded">{copied ? "check" : "content_copy"}</span>
      {copied ? "Скопировано!" : "git clone SA-Labs"}
    </button>
  );
}

/* ---------- контекстное меню логотипа (easter egg из Antigravity) ---------- */
function LogoContextMenu() {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="32" viewBox="0 0 120 32"><text x="4" y="23" font-family="Onest, sans-serif" font-size="20" font-weight="600" fill="#121317">SA Labs</text></svg>`;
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
    <div className="agy-logo-ctx-wrap" onContextMenu={(e) => e.preventDefault()}>
      {open && (
        <div className="agy-logo-ctx" role="menu">
          <button type="button" role="menuitem" onClick={copy}>
            <span className="material-symbols-rounded">content_copy</span>
            <span>Скопировать SVG</span>
            <span className={`agy-logo-ctx-status${copied ? " show" : ""}`}>Готово!</span>
          </button>
          <div className="agy-logo-ctx-divider" />
          <a role="menuitem" href="https://github.com/saaae1337/SA-Labs" target="_blank" rel="noopener noreferrer">
            <span className="material-symbols-rounded">code</span>
            <span>Исходный код</span>
          </a>
        </div>
      )}
      <button
        type="button"
        className="agy-hero-logo"
        aria-label="SA Labs"
        onClick={(e) => {
          if (e.nativeEvent.button === 0 && open) setOpen(false);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setOpen(true);
        }}
      >
        <span className="agy-hero-logo-mark material-symbols-rounded">hub</span>
        SA&nbsp;Labs
      </button>
    </div>
  );
}

/* ---------- «отправить ссылку» (mobile journey из Antigravity) ---------- */
function ShareLink() {
  const [state, setState] = useState<"idle" | "done">("idle");
  const share = async () => {
    const url = "https://github.com/saaae1337/SA-Labs";
    try {
      if (navigator.share) {
        await navigator.share({ title: "SA Labs", url });
      } else {
        await navigator.clipboard.writeText(url);
      }
      setState("done");
      setTimeout(() => setState("idle"), 2000);
    } catch {
      /* пользователь отменил */
    }
  };
  return (
    <button type="button" className="agy-share" onClick={share}>
      <span className="material-symbols-rounded">{state === "done" ? "check" : "ios_share"}</span>
      {state === "done" ? "Ссылка скопирована!" : "Отправить ссылку на рабочий стол"}
    </button>
  );
}

/* ---------- данные секций ---------- */

const FEATURES = [
  {
    id: "physical",
    title: "Физическая топология",
    desc: "Города → здания → помещения → стойки 42U → передние панели устройств. Кликните стойку — чертёж с юнитами и LED портов; кликните порт — куда воткнут кабель и где дальний конец.",
    media: "rack",
  },
  {
    id: "cli",
    title: "Живой CLI",
    desc: "Cisco IOS 15.x с режимами и сокращениями, дерево меню RouterOS 7, iproute2 в Linux, PowerShell, Proxmox qm/pct — история, Tab-дополнение и честные ошибки. Команд напечатана — значит, выполнена.",
    media: "term",
  },
  {
    id: "trace",
    title: "Трассировка пакета от и до",
    desc: "Путь пакета анимируется по настоящим кабелям: dwell-обработка на каждом хопе — ARP-запрос, решение L2/L3, NAT-трансляция, проверка ACL. Отчёт показывает вердикт «пакет прошёл от и до».",
    media: "trace",
  },
  {
    id: "labs",
    title: "Лаборатории с автопроверкой",
    desc: "34 миссии в 13 лабораториях: автогрейдер сверяет конечное состояние сети, есть режим экзамена с таймером, генератор случайных неисправностей и снимки состояния с диффом — как git для вашей сети.",
    media: "mission",
  },
];

const RELEASES = [
  {
    tag: "Продукт",
    date: "17 дек 2026",
    title: "Proxmox VE от входа до noVNC-консоли",
    desc: "Веб-интерфейс на :8006, дерево ресурсов, мастера VM/CT, запуск гостя и shell внутри — ВМ и LXC становятся полноправными узлами сети.",
  },
  {
    tag: "CLI",
    date: "v7.0",
    title: "Windows Server 2022, RDP и кабельный цех",
    desc: "Установка ОС на голое железо, PowerShell и netsh, mstsc-сессия; 19 кабелей с разъёмами RJ45/SFP+/USB/IEC и согласованием скорости.",
  },
  {
    tag: "Роутеры",
    date: "v5.0",
    title: "MikroTik hEX и OpenWrt 23.05",
    desc: "Аутентичный RouterOS 7: дерево меню, NAT, /export, WebFig. OpenWrt на Raspberry Pi: uci, LuCI на :80 — как на настоящем железе.",
  },
  {
    tag: "Инфраструктура",
    date: "v0.1713",
    title: "CI и ядро под наблюдением",
    desc: "GitHub Actions: typecheck → 268 интеграционных проверок DES-ядра → production-build на каждый push. Шаблоны issues и PR.",
  },
];

export default function Landing() {
  const heroRef = useRef<HTMLDivElement>(null);

  /* параллакс логотипа героя — лёгкий, как на Antigravity */
  useEffect(() => {
    const el = heroRef.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const onScroll = () => {
      const y = Math.min(window.scrollY, 800);
      el.style.transform = `translateY(${y * -0.12}px)`;
      el.style.opacity = String(Math.max(0, 1 - y / 620));
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <div className="agy">
      <Header />

      {/* ================= HERO ================= */}
      <section className="agy-hero" id="top">
        <div className="agy-hero-particles">
          <ParticleField
            density={230}
            particleScale={0.59}
            ringRadius={0.2}
            ringWidth={0.006}
            ringWidth2={0.107}
            ringDisplacement={0.62}
          />
        </div>
        <div className="agy-hero-content" ref={heroRef}>
          <LogoContextMenu />
          <Typed
            as="h1"
            text="Соберите сеть руками — от кабеля до продакшена"
            speed={26}
            className="agy-hero-h1"
          />
          <div className="agy-hero-cta">
            <Link href="/app" className="agy-btn agy-btn--primary">
              Открыть симулятор
            </Link>
            <Link href="/docs" className="agy-btn agy-btn--secondary">
              Документация
              <span className="material-symbols-rounded">arrow_forward</span>
            </Link>
          </div>
          <p className="agy-hero-note">
            Работает в браузере · macOS, Windows, Linux и Android — без установки
          </p>
          <ShareLink />
        </div>
        <div className="agy-hero-scroll" aria-hidden="true">
          <span className="material-symbols-rounded">keyboard_arrow_down</span>
        </div>
      </section>

      {/* ================= DEMO (видео-секция) ================= */}
      <section className="agy-demo">
        <div className="agy-container">
          <TopologyDemo />
        </div>
      </section>

      {/* ================= AGENT-FIRST (волна иконок) ================= */}
      <section className="agy-agentfirst">
        <Bouncers />
        <div className="agy-container">
          <Typed
            as="p"
            className="agy-h3 agy-agentfirst-text"
            text="SA Labs — инженерный тренажёр для сисадминов: вы строите сеть руками и отвечаете за каждый пакет."
            speed={17}
            cursorPersists
          />
        </div>
      </section>

      {/* ================= FEATURES ================= */}
      <section className="agy-features" id="features">
        <div className="agy-container">
          <div className="agy-feature-list">
            {FEATURES.map((f, i) => (
              <div className="agy-feature" key={f.id}>
                <div className="agy-feature-copy">
                  <h3 className="agy-h4 agy-feature-title">
                    <span className="agy-feature-no">0{i + 1}</span>
                    {f.title}
                  </h3>
                  <p className="agy-body muted">{f.desc}</p>
                </div>
                <div className="agy-feature-media">
                  {f.media === "rack" && <RackDemo />}
                  {f.media === "term" && <TerminalDemo />}
                  {f.media === "trace" && <TraceDemo />}
                  {f.media === "mission" && <MissionDemo />}
                </div>
              </div>
            ))}
            <div className="agy-feature-cta">
              <Link href="/app" className="agy-btn agy-btn--primary">
                Открыть симулятор
              </Link>
              <Link href="/docs" className="agy-btn agy-btn--secondary">
                Начать с документации
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ================= USE CASES ================= */}
      <UseCaseSlider />

      {/* ================= SOLUTIONS (морф-частицы) ================= */}
      <section className="agy-solutions">
        <div className="agy-container">
          <div className="agy-solution">
            <div className="agy-solution-bg left">
              <ParticleField
                density={64}
                particleScale={0.6}
                glyph="server"
                glyphZoom={3.1}
                ringRadius={0.24}
                ringWidth2={0.12}
                ringDisplacement={0.3}
                colors={[0x676a72 / 255, 0xf84242 / 255, 0x2c64ed / 255]}
              />
            </div>
            <div className="agy-solution-content">
              <p className="agy-small muted">Бесплатно · open source · MIT</p>
              <p className="agy-h4">Для инженеров</p>
              <p className="agy-h3 sub">Поднимите свою лабораторию</p>
              <Link href="/app" className="agy-btn agy-btn--primary">
                Открыть симулятор
              </Link>
            </div>
          </div>
          <div className="agy-solution">
            <div className="agy-solution-bg right">
              <ParticleField
                density={64}
                particleScale={0.6}
                glyph="cube"
                glyphZoom={3.1}
                ringRadius={0.24}
                ringWidth2={0.12}
                ringDisplacement={0.3}
                colors={[0x676a72 / 255, 0xffcf03 / 255, 0x188038 / 255]}
              />
            </div>
            <div className="agy-solution-content">
              <p className="agy-small muted">Лаборатории и автогрейдер включены</p>
              <p className="agy-h4">Для классов</p>
              <p className="agy-h3 sub">Вся аудитория — за одним стендом</p>
              <Link href="/docs" className="agy-btn agy-btn--secondary">
                Методика в документации
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ================= RELEASES (блог-карточки) ================= */}
      <section className="agy-releases" id="releases">
        <div className="agy-container">
          <div className="agy-releases-head">
            <h2 className="agy-h4">Последние релизы</h2>
            <a
              className="agy-link"
              href="https://github.com/saaae1337/SA-Labs/blob/main/CHANGELOG.md"
              target="_blank"
              rel="noopener noreferrer"
            >
              Весь changelog
              <span className="material-symbols-rounded">arrow_outward</span>
            </a>
          </div>
          <div className="agy-release-grid">
            {RELEASES.map((r) => (
              <a
                key={r.title}
                className="agy-release-card"
                href="https://github.com/saaae1337/SA-Labs/blob/main/CHANGELOG.md"
                target="_blank"
                rel="noopener noreferrer"
              >
                <span className="agy-release-cover" data-tag={r.tag} aria-hidden="true" />
                <span className="agy-release-meta">
                  <span className="agy-chip">{r.tag}</span>
                  <time>{r.date}</time>
                </span>
                <span className="agy-release-title">{r.title}</span>
                <span className="agy-release-desc">{r.desc}</span>
              </a>
            ))}
          </div>
        </div>
      </section>

      {/* ================= FOLLOW (newsletter-аналог) ================= */}
      <section className="agy-follow">
        <div className="agy-container">
          <h2 className="agy-h4">Следите за релизами — ядро растёт каждый спринт</h2>
          <div className="agy-follow-actions">
            <a
              className="agy-watch"
              href="https://github.com/saaae1337/SA-Labs/releases"
              target="_blank"
              rel="noopener noreferrer"
            >
              <span className="material-symbols-rounded">notifications</span>
              Watch releases на GitHub
              <span className="material-symbols-rounded agy-watch-arrow">arrow_forward</span>
            </a>
            <p className="agy-small muted">Релизы выходят в GitHub Releases; changelog ведётся по Keep a Changelog.</p>
          </div>
        </div>
      </section>

      {/* ================= DOWNLOAD (тёмная секция с частицами) ================= */}
      <section className="agy-download">
        <div className="agy-download-bg">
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
        <div className="agy-download-content">
          <Typed as="p" className="agy-h3" text="Запустите SA Labs локально" cursorPersists />
          <div className="agy-download-cta">
            <Link href="/app" className="agy-btn agy-btn--primary-inverse">
              Открыть симулятор
            </Link>
            <CloneButton />
          </div>
          <p className="agy-download-note agy-small">Node.js 20+ · npm install · npm run dev · PWA работает офлайн</p>
        </div>
      </section>

      {/* ================= FOOTER ================= */}
      <footer className="agy-footer">
        <div className="agy-container">
          <div className="agy-footer-grid">
            <p className="agy-footer-title">Полный контроль над сетью</p>
            <nav className="agy-footer-col" aria-label="Продукт">
              <p className="agy-caption">Продукт</p>
              <Link href="/app">Симулятор</Link>
              <a href="#features">Возможности</a>
              <a href="#cases">Кейсы</a>
              <a href="#releases">Дорожная карта</a>
            </nav>
            <nav className="agy-footer-col" aria-label="Ресурсы">
              <p className="agy-caption">Ресурсы</p>
              <Link href="/docs">Документация</Link>
              <a
                href="https://github.com/saaae1337/SA-Labs/blob/main/CHANGELOG.md"
                target="_blank"
                rel="noopener noreferrer"
              >
                Changelog
              </a>
              <a href="https://github.com/saaae1337/SA-Labs/issues" target="_blank" rel="noopener noreferrer">
                Issues
              </a>
              <a href="https://github.com/saaae1337/SA-Labs" target="_blank" rel="noopener noreferrer">
                GitHub ↗
              </a>
            </nav>
          </div>
          <div className="agy-footer-bottom">
            <span className="agy-footer-logo">
              <span className="material-symbols-rounded">hub</span>
              SA&nbsp;Labs
            </span>
            <nav className="agy-footer-legal" aria-label="Правовая информация">
              <span>MIT License</span>
              <span>© 2026 SA Labs</span>
              <span>open-source network simulator</span>
            </nav>
          </div>
        </div>
      </footer>
    </div>
  );
}
