import Link from "next/link";

const FEATURES = [
  {
    icon: "🖥",
    title: "Всё в браузере",
    text: "Ничего не нужно устанавливать: DES-ядро работает в Web Worker, терминалы — на xterm.js. PWA доступна офлайн.",
  },
  {
    icon: "⌨️",
    title: "Реализм CLI",
    text: "Cisco IOS 15.x-стиль: режимы user/priv/config, префиксные сокращения (conf t, sh ip int br), Tab, «?», история, % Invalid input с кареткой.",
  },
  {
    icon: "🧪",
    title: "Живая симуляция",
    text: "Ethernet, ARP, IPv4, ICMP, VLAN 802.1Q, STP с таймерами. Таблицы MAC/ARP/маршрутов считаются по-настоящему, пакеты видно на канвасе.",
  },
  {
    icon: "🔎",
    title: "Инспектор пакетов",
    text: "Wireshark-подобный список кадров: разбор заголовков Ethernet → VLAN → IP → ICMP/ARP, фильтры по протоколу и отброшенным пакетам.",
  },
  {
    icon: "🎓",
    title: "Педагогический движок",
    text: "Миссии с автопроверкой конечного состояния сети (ping-проверки считаются в виртуальном времени), подсказки и эталонные решения.",
  },
  {
    icon: "📦",
    title: "Открытый формат",
    text: "Лаборатория — обычный JSON: узлы, связи, конфиги, миссии, seed для воспроизводимости. Сохранение в браузере (IndexedDB) и экспорт/импорт файлов.",
  },
];

const CHECKLIST = [
  "DES-ядро работает в Web Worker и не блокирует UI",
  "Редактор: drag-and-drop, соединения, валидация",
  "3 типа устройств: ПК (Linux), коммутатор L2, роутер Cisco IOS",
  "40+ CLI-команд: автодополнение, подсказки, история",
  "ping, ARP и статическая маршрутизация работают end-to-end",
  "Сохранение и загрузка лабораторий в JSON",
  "Инспектор пакетов с разбором заголовков",
  "PWA с офлайн-режимом",
  "Landing page и документация",
  "3 демо-лаборатории с миссиями",
];

export default function Landing() {
  return (
    <div className="landing">
      <header className="landing-header">
        <Link href="/" className="logo"><span className="logo-mark">SA</span> SA Labs</Link>
        <nav>
          <Link href="/docs">Документация</Link>
          <a href="#mvp">MVP</a>
          <a href="#roadmap">Дорожная карта</a>
          <Link href="/app" className="btn small primary">Открыть симулятор</Link>
        </nav>
      </header>

      <section className="hero">
        <div className="hero-badge">Открытый веб-симулятор сетей · MVP v0.1</div>
        <h1>
          От первого кабеля <span className="grad">до маршрутизации</span> —<br />в одном браузере
        </h1>
        <p>
          SA Labs — симулятор компьютерных сетей с реалистичным CLI Cisco IOS и Linux,
          дискретно-событийным ядром и автоматической проверкой лабораторных работ.
          Без установки, без платных образов — просто откройте вкладку.
        </p>
        <div className="hero-cta">
          <Link href="/app" className="btn primary">Запустить симулятор →</Link>
          <Link href="/docs" className="btn ghost">Документация</Link>
        </div>
      </section>

      <section className="section" id="features">
        <h2>Что уже умеет MVP</h2>
        <p className="section-sub">Реализовано по чек-листу готовности MVP из плана разработки SA Labs v1.0.</p>
        <div className="grid-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="feature-card">
              <div className="f-icon">{f.icon}</div>
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="section" id="mvp">
        <h2>Чек-лист готовности MVP</h2>
        <p className="section-sub">Каждый пункт плана — в продукте. Проверяется интеграционным тестом ядра (41 проверка) и сценариями в браузере.</p>
        <div className="checklist">
          {CHECKLIST.map((c) => (
            <div key={c} className="check-item"><span className="ok-mark">✓</span>{c}</div>
          ))}
        </div>
      </section>

      <section className="section" id="roadmap">
        <h2>Дорожная карта</h2>
        <p className="section-sub">18 месяцев от MVP до дата-центра. MVP — сделан, дальше по плану.</p>
        <div className="phases">
          <div className="phase-card done">
            <span className="ph-status now">готово</span>
            <div className="ph-tag">Фаза 1 · MVP</div>
            <h3>«Первая сеть»</h3>
            <ul>
              <li>DES-ядро в Web Worker</li>
              <li>ПК + коммутатор + роутер</li>
              <li>40+ команд CLI</li>
              <li>ping, ARP, статика</li>
              <li>Инспектор пакетов</li>
            </ul>
          </div>
          <div className="phase-card">
            <span className="ph-status later">v1.0</span>
            <div className="ph-tag">Фаза 2</div>
            <h3>«Домашняя лаборатория»</h3>
            <ul>
              <li>WASM iproute2/nftables</li>
              <li>DHCP, DNS, NAT</li>
              <li>Mikrotik / OpenWRT</li>
              <li>20+ миссий</li>
            </ul>
          </div>
          <div className="phase-card">
            <span className="ph-status later">v1.5</span>
            <div className="ph-tag">Фаза 3</div>
            <h3>«Офис и филиал»</h3>
            <ul>
              <li>OSPF, EIGRP, ACL</li>
              <li>Windows Server</li>
              <li>Экзамены, диффы</li>
              <li>Маркетплейс лабораторий</li>
            </ul>
          </div>
          <div className="phase-card">
            <span className="ph-status later">v2.0</span>
            <div className="ph-tag">Фаза 4</div>
            <h3>«Дата-центр»</h3>
            <ul>
              <li>Spine-leaf, BGP, VXLAN</li>
              <li>100+ устройств, шардинг</li>
              <li>Мультиплеер, CTF</li>
            </ul>
          </div>
        </div>
      </section>

      <footer className="landing-footer">
        SA Labs — Полный план разработки, версия 1.0 · открытый проект · MIT / AGPL / CC-BY · 2026
      </footer>
    </div>
  );
}
