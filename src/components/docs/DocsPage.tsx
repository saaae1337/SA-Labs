"use client";

/* Документация SA Labs — фирменная дизайн-система лендинга «Workbench»:
   фиксированная шапка с мега-меню, липкое оглавление со скролл-спаем
   и фильтром, СВОРАЧИВАЕМЫЕ разделы (состояние в localStorage, «всё/ничего»,
   разворот по хешу и клику из оглавления), сворачиваемые подразделы внутри,
   терминальные блоки кода с копированием, карточки-таблицы, callout-подсказки,
   живой вордмарк в футере. */

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Header from "@/components/landing/sa/Header";
import Footer from "@/components/landing/sa/Footer";
import Reveal from "@/components/landing/sa/Reveal";
import Typed from "@/components/landing/sa/Typed";
import { DocSection } from "./ui";
import Ico from "@/components/landing/sa/Ico";
import {
  SecStart,
  SecDevices,
  SecCliIos,
  SecCliLinux,
  SecServices,
  SecDhcp,
  SecDns,
  SecNat,
  SecAcl,
  SecOspf,
  SecL3,
  SecDiagnostics,
  SecMissions,
} from "./sections-core";
import {
  SecEditor,
  SecJournal,
  SecFormat,
  SecHotkeys,
  SecCables,
  SecPower,
  SecOs,
  SecPve,
  SecUi,
  SecWebui,
  SecHow,
} from "./sections-workbench";
import {
  SecWalkthrough,
  SecHardware,
  SecWindows,
  SecCity,
  SecMikrotik,
  SecWifi,
  SecScale,
  SecFaq,
  SecDev,
} from "./sections-extra";
import { SecArchitecture, SecRoles, SecIpv6 } from "./sections-net";
import { SecVrrp, SecRedundancy, SecSecurity } from "./sections-ha";
import usePageParallax from "@/components/landing/sa/usePageParallax";

/* ---------- оглавление ---------- */
const SECTIONS = [
  { id: "start", no: "01", title: "Быстрый старт", hint: "первая сеть за 5 минут" },
  { id: "devices", no: "02", title: "Каталог устройств", hint: "19 типов, CLI и порты" },
  { id: "cli-ios", no: "03", title: "CLI Cisco IOS", hint: "режимы, VLAN, NAT, OSPF" },
  { id: "cli-linux", no: "04", title: "CLI Linux (ПК и сервер)", hint: "iproute2 и systemd" },
  { id: "services", no: "05", title: "Службы сервера", hint: "nginx, bind9, dhcpd, sshd" },
  { id: "dhcp", no: "06", title: "DHCP: клиент и сервер", hint: "DORA и аренды" },
  { id: "dns", no: "07", title: "DNS: имена в сети", hint: "резолв и зоны" },
  { id: "nat", no: "08", title: "NAT и PAT", hint: "overload и статика" },
  { id: "acl", no: "09", title: "ACL: списки доступа", hint: "standard/extended" },
  { id: "ospf", no: "10", title: "OSPF: динамическая маршрутизация", hint: "hello → LSDB → SPF" },
  { id: "l3switch", no: "11", title: "Коммутатор L3 и меж-VLAN", hint: "SVI и ip routing" },
  { id: "diagnostics", no: "12", title: "Диагностика", hint: "инспектор и таблицы" },
  { id: "missions", no: "13", title: "Миссии и экзамены", hint: "автогрейдер" },
  { id: "editor", no: "14", title: "Редактор и режимы канваса", hint: "шесть режимов" },
  { id: "journal", no: "15", title: "Журнал, снимки, экспорт", hint: "дифф и откат" },
  { id: "format", no: "16", title: "Формат лаборатории (JSON)", hint: "v1.2" },
  { id: "hotkeys", no: "17", title: "Горячие клавиши", hint: "Ctrl+K и не только" },
  { id: "cables", no: "18", title: "Кабели, разъёмы и порты", hint: "19 кабелей" },
  { id: "power", no: "19", title: "Питание стойки: PDU и ИБП", hint: "гейтинг" },
  { id: "os", no: "20", title: "Операционные системы устройств", hint: "установка" },
  { id: "pve", no: "21", title: "Proxmox VE: гипервизор", hint: "ВМ и LXC" },
  { id: "ui40", no: "22", title: "Панель управления и меню", hint: "мышиный слой" },
  { id: "webui", no: "23", title: "Веб-интерфейсы устройств", hint: "браузер оператора" },
  { id: "how", no: "24", title: "Как это работает (DES)", hint: "ядро симуляции" },
  { id: "walkthrough", no: "25", title: "Офисная сеть с нуля", hint: "сквозной сценарий" },
  { id: "hardware", no: "26", title: "Железо и ресурсы", hint: "апгрейд и лимиты" },
  { id: "windows", no: "27", title: "Windows 11 и Server", hint: "десктоп, RDP, AD" },
  { id: "city", no: "28", title: "Городская сеть Верхнегорск", hint: "~60 устройств, 16 площадок" },
  { id: "mikrotik", no: "29", title: "MikroTik RouterOS и OpenWrt", hint: "дерево меню, uci" },
  { id: "wifi", no: "30", title: "Wi-Fi: точки и клиенты", hint: "SSID, WPA2, air-линки" },
  { id: "scale", no: "31", title: "Крупные топологии", hint: "кампус и ЦОД" },
  { id: "faq", no: "32", title: "FAQ: устранение неполадок", hint: "чеклисты" },
  { id: "dev", no: "33", title: "Разработка и вклад", hint: "стек, тесты, CI" },
  { id: "architecture", no: "34", title: "Архитектура сети", hint: "участки и домены" },
  { id: "roles", no: "35", title: "Профессия: админ, инженер, архитектор", hint: "роли и чеклисты" },
  { id: "ipv6", no: "36", title: "IPv6 и OSPFv3", hint: "адресация, NDP, v3-соседства" },
  { id: "vrrp", no: "37", title: "VRRP: резервный шлюз", hint: "выборы, failover, preempt" },
  { id: "redundancy", no: "38", title: "Отказоустойчивость", hint: "SPOF, floating static, STP+VRRP+OSPF" },
  { id: "security", no: "39", title: "Безопасность: зоны и харденинг", hint: "матрица потоков, DMZ, SSH" },
];

const STORE_KEY = "sa_docs_open_v2";

const SECTION_CONTENT: Record<string, () => React.ReactNode> = {
  start: SecStart,
  devices: SecDevices,
  "cli-ios": SecCliIos,
  "cli-linux": SecCliLinux,
  services: SecServices,
  dhcp: SecDhcp,
  dns: SecDns,
  nat: SecNat,
  acl: SecAcl,
  ospf: SecOspf,
  l3switch: SecL3,
  diagnostics: SecDiagnostics,
  missions: SecMissions,
  editor: SecEditor,
  journal: SecJournal,
  format: SecFormat,
  hotkeys: SecHotkeys,
  cables: SecCables,
  power: SecPower,
  os: SecOs,
  pve: SecPve,
  ui40: SecUi,
  webui: SecWebui,
  how: SecHow,
  walkthrough: SecWalkthrough,
  hardware: SecHardware,
  windows: SecWindows,
  city: SecCity,
  mikrotik: SecMikrotik,
  wifi: SecWifi,
  scale: SecScale,
  faq: SecFaq,
  dev: SecDev,
  architecture: SecArchitecture,
  roles: SecRoles,
  ipv6: SecIpv6,
  vrrp: SecVrrp,
  redundancy: SecRedundancy,
  security: SecSecurity,
};

export default function DocsPage() {
  usePageParallax();
  const [progress, setProgress] = useState(0);
  const [active, setActive] = useState("start");
  const [filter, setFilter] = useState("");
  const [showTop, setShowTop] = useState(false);
  const navRef = useRef<HTMLDivElement>(null);

  /* открытые разделы: детерминированный дефолт для SSR;
     localStorage подмешиваем после монтирования (иначе hydration mismatch) */
  const [openMap, setOpenMap] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const s of SECTIONS) initial[s.id] = false;
    initial.start = true;
    initial.faq = true;
    return initial;
  });

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const stored = JSON.parse(raw) as Record<string, boolean>;
        setOpenMap((m) => ({ ...m, ...stored }));
      }
    } catch {
      /* приватный режим — не страшно */
    }
  }, []);

  const setOpen = useCallback((id: string, open: boolean) => {
    setOpenMap((m) => (m[id] === open ? m : { ...m, [id]: open }));
  }, []);

  /* персист состояния раскрытости */
  useEffect(() => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(openMap));
    } catch {
      /* приватный режим — не страшно */
    }
  }, [openMap]);

  const expandAll = useCallback(() => {
    const all: Record<string, boolean> = {};
    for (const s of SECTIONS) all[s.id] = true;
    setOpenMap(all);
  }, []);
  const collapseAll = useCallback(() => {
    const all: Record<string, boolean> = {};
    for (const s of SECTIONS) all[s.id] = false;
    setOpenMap(all);
  }, []);
  const allOpen = useMemo(() => SECTIONS.every((s) => openMap[s.id]), [openMap]);

  /* хеш: разворачиваем целевой раздел и скроллим */
  const goToHash = useCallback((hash: string) => {
    const id = hash.replace(/^#/, "");
    if (!SECTIONS.some((s) => s.id === id)) return false;
    setOpenMap((m) => ({ ...m, [id]: true }));
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
    return true;
  }, []);

  useEffect(() => {
    if (window.location.hash) goToHash(window.location.hash);
    const onHash = () => goToHash(window.location.hash);
    window.addEventListener("hashchange", onHash);
    /* печать: разворачиваем всё, чтобы разделы не пропадали из PDF */
    const onBefore = () => {
      const all: Record<string, boolean> = {};
      for (const s of SECTIONS) all[s.id] = true;
      setOpenMap(all);
    };
    window.addEventListener("beforeprint", onBefore);
    return () => {
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener("beforeprint", onBefore);
    };
  }, [goToHash, setOpenMap]);

  /* клик по ссылке оглавления: развернуть и проскроллить */
  const onTocClick = useCallback(
    (e: React.MouseEvent, id: string) => {
      e.preventDefault();
      if (window.location.hash !== `#${id}`) {
        history.replaceState(null, "", `#${id}`);
      }
      goToHash(`#${id}`);
    },
    [goToHash],
  );

  /* скролл-спай: подсветка активного раздела в оглавлении */
  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>(".sa-doc-sec"));
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) setActive(e.target.id);
        }
      },
      { rootMargin: "-15% 0px -70% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  /* кнопка «наверх» + полоса прогресса чтения */
  useEffect(() => {
    const onScroll = () => {
      setShowTop(window.scrollY > 900);
      const h = document.documentElement;
      const max = h.scrollHeight - h.clientHeight;
      setProgress(max > 0 ? Math.min(1, window.scrollY / max) : 0);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  /* активная ссылка всегда видна в списке; крутится только сам список —
     scrollIntoView внутри position:sticky уводит страницу в осцилляцию */
  useEffect(() => {
    const nav = navRef.current?.querySelector<HTMLElement>(".sa-docs-nav");
    const el = nav?.querySelector<HTMLElement>(`a[href="#${active}"]`);
    if (!nav || !el) return;
    const navBox = nav.getBoundingClientRect();
    const elBox = el.getBoundingClientRect();
    if (elBox.top < navBox.top || elBox.bottom > navBox.bottom) {
      nav.scrollTop += elBox.top - navBox.top - nav.clientHeight / 2 + elBox.height / 2;
    }
  }, [active]);

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return SECTIONS;
    return SECTIONS.filter(
      (s) => s.title.toLowerCase().includes(q) || s.no.includes(q) || (s.hint ?? "").toLowerCase().includes(q),
    );
  }, [filter]);

  const openCount = useMemo(() => SECTIONS.filter((s) => openMap[s.id]).length, [openMap]);

  return (
    <div className="sa sa-docs">
      <Header />

      {/* ================= HERO ================= */}
      <span className="sa-docs-progress" aria-hidden="true">
        <i style={{ transform: `scaleX(${progress})` }} />
      </span>

      <section className="sa-docs-hero">
        {/* параллакс-декор героя: сетка уезжает, свечение плывёт навстречу */}
        <div className="sa-deco sa-docs-hero-grid" data-para="-0.07" aria-hidden="true" />
        <div className="sa-deco sa-docs-hero-glow" data-para="0.12" aria-hidden="true" />
        <div className="sa-container">
          <nav className="sa-docs-crumbs" aria-label="Хлебные крошки">
            <Link href="/">Главная</Link>
            <Ico n="chevron_right" />
            <span>Документация</span>
          </nav>
          <Typed as="h1" className="sa-docs-title" text="Документация SA Labs" speed={24} />
          <p className="sa-docs-lead">
            Всё о симуляторе: от первого кабеля до OSPF, Proxmox и экзаменов. Каждый раздел — про то, как сеть
            работает на самом деле: команды выполняются, пакеты считаются, автогрейдер проверяет результат.
          </p>
          <div className="sa-docs-meta">
            <span className="sa-chip">Симулятор сетей</span>
            <span className="sa-chip">Формат лаборатории JSON v1.2</span>
            <span className="sa-chip">36 разделов · сворачиваются</span>
          </div>
        </div>
      </section>

      {/* ================= LAYOUT ================= */}
      <div className="sa-container sa-docs-layout">
        {/* --- липкое оглавление --- */}
        <aside className="sa-docs-side" aria-label="Оглавление">
          <div className="sa-docs-side-sticky" ref={navRef}>
            <label className="sa-docs-search">
              <Ico n="search" />
              <input
                type="search"
                placeholder="Поиск по разделам"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                aria-label="Поиск по разделам документации"
              />
            </label>
            <div className="sa-docs-nav-tools">
              <span className="sa-docs-open-count">
                открыто {openCount}/{SECTIONS.length}
              </span>
              <div className="sa-docs-nav-btns">
                <button
                  type="button"
                  className="sa-docs-nav-btn"
                  onClick={expandAll}
                  disabled={allOpen}
                  title="Развернуть все разделы"
                >
                  <Ico n="unfold_more" />
                  всё
                </button>
                <button
                  type="button"
                  className="sa-docs-nav-btn"
                  onClick={collapseAll}
                  disabled={openCount === 0}
                  title="Свернуть все разделы"
                >
                  <Ico n="unfold_less" />
                  ничего
                </button>
              </div>
            </div>
            <nav className="sa-docs-nav">
              {visible.map((s) => (
                <a
                  key={s.id}
                  href={`#${s.id}`}
                  className={active === s.id ? "active" : ""}
                  onClick={(e) => onTocClick(e, s.id)}
                >
                  <span className="no">{s.no}</span>
                  {s.title}
                </a>
              ))}
              {visible.length === 0 && <p className="sa-docs-nav-empty">Ничего не найдено</p>}
            </nav>
            <p className="sa-docs-nav-note">Состояние раскрытых разделов сохраняется в браузере.</p>
          </div>
        </aside>

        {/* --- статья --- */}
        <article className="sa-docs-article">
          {/* мобильное оглавление */}
          <details className="sa-docs-toc-mobile">
            <summary>
              <Ico n="list" /> Содержание · 36 разделов
            </summary>
            <nav>
              {SECTIONS.map((s) => (
                <a key={s.id} href={`#${s.id}`} onClick={(e) => onTocClick(e, s.id)}>
                  <span className="no">{s.no}</span>
                  {s.title}
                </a>
              ))}
            </nav>
          </details>

          <p className="sa-docs-intro">
            Разделы свёрнуты до заголовков: клик разворачивает нужный, вложенные блоки «▸» прячут
            подробности и команды. Кнопки «всё / ничего» в оглавлении управляют всеми сразу.
          </p>

          {SECTIONS.map((s) => {
            const Content = SECTION_CONTENT[s.id];
            return (
              <DocSection
                key={s.id}
                id={s.id}
                no={s.no}
                title={s.title}
                hint={s.hint}
                open={!!openMap[s.id]}
                onToggle={setOpen}
              >
                <Content />
              </DocSection>
            );
          })}

          {/* ============ CTA ============ */}
          <Reveal>
            <section className="sa-docs-cta">
              <h3 className="sa-h3">Проверьте документацию на практике</h3>
              <p>Теория сразу закрепляется в симуляторе: соберите стенд из раздела и запустите автопроверку.</p>
              <div className="sa-docs-cta-row">
                <Link href="/app" className="sa-btn sa-btn--primary-inverse">
                  Открыть симулятор
                </Link>
                <a
                  href="https://github.com/saaae1337/SA-Labs"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="sa-btn sa-btn--secondary-inverse"
                >
                  GitHub
                  <Ico n="arrow_outward" />
                </a>
              </div>
            </section>
          </Reveal>
        </article>
      </div>

      <Footer />

      {/* наверх */}
      <button
        type="button"
        className={`sa-docs-top${showTop ? " show" : ""}`}
        aria-label="Наверх"
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      >
        <Ico n="arrow_upward" />
      </button>
    </div>
  );
}
