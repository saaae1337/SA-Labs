"use client";

/* Шапка в стиле antigravity.google: навигация + под ней полная анонс-полоса
   (светлая, с чипом «Новое», разделителем и крестиком), фиксированная группа
   прячется при скролле вниз и возвращается при скролле вверх — как на оригинале.
   Мега-меню, компактные pill-кнопки справа, мобильное меню. */

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

const PILL_KEY = "sagy_pill_dismissed_v2";

const MENUS: Record<string, { label: string; items: { title: string; desc: string; href: string; external?: boolean }[] }> = {
  product: {
    label: "Продукт — исследуйте лабораторию",
    items: [
      { title: "Симулятор", desc: "Полноценный стенд в браузере: сборка, настройка, трассировка пакетов", href: "/app" },
      { title: "Физическая топология", desc: "Города → здания → стойки 42U → передние панели и порты", href: "/app" },
      { title: "Живой CLI", desc: "Cisco IOS 15.x, MikroTik RouterOS 7, Linux iproute2, Windows, Proxmox VE", href: "/documentation" },
      { title: "Лаборатории", desc: "34 миссии в 13 лабораториях с автопроверкой и экзаменом", href: "/documentation" },
    ],
  },
  cases: {
    label: "Кейсы — для каждой роли",
    items: [
      { title: "Сисадмин", desc: "Домашняя и офисная сеть: VLAN, DHCP, NAT, файрвол", href: "/app" },
      { title: "Сетевой инженер", desc: "OSPF, STP, ACL и трассировка до кадра", href: "/app" },
      { title: "Преподаватель", desc: "Готовые лабы, автогрейдер, режим экзамена", href: "/documentation" },
    ],
  },
  resources: {
    label: "Ресурсы — всё для работы",
    items: [
      { title: "Документация", desc: "Быстрый старт, CLI-справочник, разбор DES-ядра", href: "/documentation" },
      { title: "Changelog", desc: "Что нового в каждой версии — от MVP до Proxmox", href: "https://github.com/saaae1337/SA-Labs/blob/main/CHANGELOG.md", external: true },
      { title: "GitHub", desc: "Исходный код, issues и обсуждения — MIT-лицензия", href: "https://github.com/saaae1337/SA-Labs", external: true },
      { title: "Дорожная карта", desc: "Фазы: EIGRP/BGP, Windows Server AD, мультиплеер", href: "/#releases" },
    ],
  },
};

export default function Header() {
  const [barOpen, setBarOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastY = useRef(0);

  useEffect(() => {
    try {
      if (localStorage.getItem(PILL_KEY) !== "1") setBarOpen(true);
    } catch {
      setBarOpen(true);
    }
    /* прячем шапку при скролле вниз, показываем при скролле вверх — как на antigravity */
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 8);
      if (y < 96) setHidden(false);
      else if (y > lastY.current + 6) setHidden(true);
      else if (y < lastY.current - 6) setHidden(false);
      lastY.current = y;
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const dismissBar = () => {
    setBarOpen(false);
    try {
      localStorage.setItem(PILL_KEY, "1");
    } catch {
      /* noop */
    }
  };

  const hoverOpen = (key: string) => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    setOpenMenu(key);
  };
  const hoverClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setOpenMenu(null), 140);
  };

  const menu = openMenu ? MENUS[openMenu] : null;

  return (
    <header className={`agy-header${scrolled ? " scrolled" : ""}${hidden ? " hide" : ""}`}>
      <div className="agy-nav" data-menu-open={openMenu ?? undefined}>
        <div className="agy-nav-inner">
          <Link href="/" className="agy-logo" aria-label="SA Labs — на главную">
            <span className="agy-logo-mark material-symbols-rounded">hub</span>
            <span className="agy-logo-text">SA&nbsp;Labs</span>
          </Link>

          <nav className="agy-menu" aria-label="Основная навигация">
            <button
              type="button"
              className={`agy-menu-btn${openMenu === "product" ? " open" : ""}`}
              onMouseEnter={() => hoverOpen("product")}
              onMouseLeave={hoverClose}
              onClick={() => setOpenMenu(openMenu === "product" ? null : "product")}
              aria-expanded={openMenu === "product"}
            >
              Продукт
              <span className="material-symbols-rounded">expand_more</span>
            </button>
            <button
              type="button"
              className={`agy-menu-btn${openMenu === "cases" ? " open" : ""}`}
              onMouseEnter={() => hoverOpen("cases")}
              onMouseLeave={hoverClose}
              onClick={() => setOpenMenu(openMenu === "cases" ? null : "cases")}
              aria-expanded={openMenu === "cases"}
            >
              Кейсы
              <span className="material-symbols-rounded">expand_more</span>
            </button>
            <Link href="/documentation" className="agy-menu-btn" onMouseEnter={hoverClose}>
              Документация
            </Link>
            <button
              type="button"
              className={`agy-menu-btn${openMenu === "resources" ? " open" : ""}`}
              onMouseEnter={() => hoverOpen("resources")}
              onMouseLeave={hoverClose}
              onClick={() => setOpenMenu(openMenu === "resources" ? null : "resources")}
              aria-expanded={openMenu === "resources"}
            >
              Ресурсы
              <span className="material-symbols-rounded">expand_more</span>
            </button>
          </nav>

          <div className="agy-nav-cta">
            <a
              href="https://github.com/saaae1337/SA-Labs"
              target="_blank"
              rel="noopener noreferrer"
              className="agy-btn agy-btn--secondary agy-btn--compact"
            >
              GitHub
            </a>
            <Link href="/app" className="agy-btn agy-btn--primary agy-btn--compact">
              Открыть симулятор
            </Link>
            <button
              type="button"
              className="agy-burger"
              aria-label="Меню"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen(!mobileOpen)}
            >
              <span className="material-symbols-rounded">{mobileOpen ? "close" : "menu"}</span>
            </button>
          </div>
        </div>

        {/* мега-меню */}
        <div
          className={`agy-mega${menu ? " open" : ""}`}
          onMouseEnter={() => openMenu && hoverOpen(openMenu)}
          onMouseLeave={hoverClose}
          aria-hidden={!menu}
        >
          {menu && (
            <div className="agy-mega-inner">
              <p className="agy-mega-label">{menu.label}</p>
              <div className="agy-mega-grid">
                {menu.items.map((item) =>
                  item.external ? (
                    <a key={item.title} href={item.href} target="_blank" rel="noopener noreferrer" className="agy-mega-item">
                      <span className="agy-mega-title">{item.title}</span>
                      <span className="agy-mega-desc">{item.desc}</span>
                    </a>
                  ) : (
                    <Link key={item.title} href={item.href} className="agy-mega-item" onClick={() => setOpenMenu(null)}>
                      <span className="agy-mega-title">{item.title}</span>
                      <span className="agy-mega-desc">{item.desc}</span>
                    </Link>
                  ),
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* анонс-полоса под навигацией — как NEW-бар на antigravity */}
      {barOpen && (
        <div className="agy-announce" role="region" aria-label="Новый анонс">
          <span className="agy-announce-badge">
            <span className="material-symbols-rounded">auto_awesome</span>
            Новое
          </span>
          <p className="agy-announce-text">Proxmox VE 8.2, Windows Server 2022 и RDP — теперь в SA Labs</p>
          <span className="agy-announce-div" aria-hidden="true" />
          <Link href="/documentation" className="agy-announce-cta">
            Читать
            <span className="material-symbols-rounded">arrow_forward</span>
          </Link>
          <button type="button" className="agy-announce-close" aria-label="Скрыть анонс" onClick={dismissBar}>
            <span className="material-symbols-rounded">close</span>
          </button>
        </div>
      )}

      {/* мобильное меню */}
      {mobileOpen && (
        <div className="agy-mobile">
          <nav aria-label="Мобильная навигация">
            <Link href="/app" onClick={() => setMobileOpen(false)} className="agy-mobile-link big">
              Открыть симулятор
            </Link>
            <Link href="/documentation" onClick={() => setMobileOpen(false)} className="agy-mobile-link">
              Документация
            </Link>
            <a href="#features" onClick={() => setMobileOpen(false)} className="agy-mobile-link">
              Возможности
            </a>
            <a href="#cases" onClick={() => setMobileOpen(false)} className="agy-mobile-link">
              Кейсы
            </a>
            <a href="#releases" onClick={() => setMobileOpen(false)} className="agy-mobile-link">
              Релизы
            </a>
            <a
              href="https://github.com/saaae1337/SA-Labs"
              target="_blank"
              rel="noopener noreferrer"
              className="agy-mobile-link"
            >
              GitHub ↗
            </a>
          </nav>
        </div>
      )}
    </header>
  );
}
