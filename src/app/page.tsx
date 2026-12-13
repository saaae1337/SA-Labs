/* SA Labs — лендинг «техпаспорт»: инженерная бумага, чертёжная схема сети,
   моноширинные подписи, без градиентов и стоковых hero-баннеров. */
import Link from "next/link";

function HeroScheme() {
  return (
    <svg viewBox="0 0 1100 300" style={{ display: "block", width: "100%", height: "auto" }} role="img" aria-label="Схема лабораторной сети">
      <defs>
        <marker id="dot" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="4" markerHeight="4">
          <circle cx="4" cy="4" r="3" fill="#9C5B00" />
        </marker>
      </defs>
      {/* сетка */}
      {Array.from({ length: 21 }, (_, i) => (
        <line key={`v${i}`} x1={i * 55} y1="0" x2={i * 55} y2="300" stroke="#D6D0C0" strokeWidth="0.6" />
      ))}
      {Array.from({ length: 6 }, (_, i) => (
        <line key={`h${i}`} x1="0" y1={i * 60} x2="1100" y2={i * 60} stroke="#D6D0C0" strokeWidth="0.6" />
      ))}
      {/* линки */}
      <line x1="150" y1="150" x2="380" y2="150" stroke="#1C1A13" strokeWidth="2" />
      <line x1="470" y1="150" x2="690" y2="150" stroke="#1C1A13" strokeWidth="2" />
      <line x1="780" y1="150" x2="950" y2="150" stroke="#1C1A13" strokeWidth="2" />
      <line x1="380" y1="230" x2="380" y2="238" stroke="#D6D0C0" strokeWidth="1.4" />
      <line x1="690" y1="230" x2="690" y2="238" stroke="#D6D0C0" strokeWidth="1.4" />
      {/* пакеты */}
      <rect x="240" y="145" width="10" height="10" fill="#9C5B00">
        <animate attributeName="x" values="150;380;150" dur="4s" repeatCount="indefinite" />
      </rect>
      <rect x="540" y="145" width="10" height="10" fill="#2B6B40">
        <animate attributeName="x" values="470;690;470" dur="3.2s" repeatCount="indefinite" />
      </rect>
      <rect x="830" y="145" width="10" height="10" fill="#1C1A13">
        <animate attributeName="x" values="780;950;780" dur="3.6s" repeatCount="indefinite" />
      </rect>
      {/* узлы */}
      {[
        { x: 105, y: 120, w: 90, h: 60, t: "PC-Вася", s: "linux" },
        { x: 335, y: 120, w: 90, h: 60, t: "SW-1", s: "vlan·stp" },
        { x: 645, y: 120, w: 90, h: 60, t: "R-1", s: "nat·acl" },
        { x: 905, y: 120, w: 90, h: 60, t: "SRV-1", s: "dhcp·dns" },
      ].map((n, i) => (
        <g key={i}>
          <rect x={n.x} y={n.y} width={n.w} height={n.h} fill="#F9F7F0" stroke="#1C1A13" strokeWidth="1.6" />
          <path d={`M${n.x} ${n.y + 8}V${n.y}H${n.x + 8}`} stroke="#9C5B00" strokeWidth="1.6" fill="none" />
          <path d={`M${n.x + n.w - 8} ${n.y}H${n.x + n.w}V${n.y + 8}`} stroke="#9C5B00" strokeWidth="1.6" fill="none" />
          <rect x={n.x + 8} y={n.y + 8} width="6" height="6" fill="#2B6B40" />
          <text x={n.x + n.w / 2} y={n.y + 32} textAnchor="middle" style={{ font: "600 13px Archivo, sans-serif", fill: "#1C1A13" }}>{n.t}</text>
          <text x={n.x + n.w / 2} y={n.y + 48} textAnchor="middle" style={{ font: "400 9px 'IBM Plex Mono', monospace", fill: "#6F6B5D", letterSpacing: "0.08em" }}>{n.s}</text>
        </g>
      ))}
      {/* аннотации */}
      <text x="150" y="105" style={{ font: "400 9px 'IBM Plex Mono', monospace", fill: "#9C5B00", letterSpacing: "0.1em" }}>ETH0 · DHCP</text>
      <text x="470" y="105" style={{ font: "400 9px 'IBM Plex Mono', monospace", fill: "#9C5B00", letterSpacing: "0.1em" }}>TRUNK VLAN 10,20</text>
      <text x="780" y="105" style={{ font: "400 9px 'IBM Plex Mono', monospace", fill: "#9C5B00", letterSpacing: "0.1em" }}>NAT OVERLOAD</text>
      <text x="905" y="215" style={{ font: "400 9px 'IBM Plex Mono', monospace", fill: "#6F6B5D", letterSpacing: "0.1em" }}>FIG. 01 — ЛАБОРАТОРНЫЙ СТЕНД</text>
    </svg>
  );
}

const FEATURES = [
  {
    no: "01",
    title: "Реализм CLI",
    text: "Cisco IOS 15.x-стиль: режимы user/priv/config, префиксные сокращения (conf t, sh ip int br), Tab и «?», история, % Invalid input с кареткой. Linux-узлы живут в iproute2: ip, dhclient, dig, curl, traceroute, systemctl.",
    meta: "CLI-команд: 130+",
  },
  {
    no: "02",
    title: "Полный стек протоколов",
    text: "Ethernet, ARP, IPv4/ICMP, VLAN 802.1Q, STP с таймерами, DHCP (полный DORA), DNS-запросы, NAT/PAT со статикой и перегрузкой, ACL standard/extended, OSPFv2 (hello → LSDB → SPF), TCP-handshake и HTTP, traceroute по TTL.",
    meta: "протоколов: 14 · все считаются по-настоящему",
  },
  {
    no: "03",
    title: "DES-ядро в Web Worker",
    text: "Дискретно-событийная симуляция: min-heap событий, виртуальное время, seed и полная детерминированность. Один JSON + одни действия = один результат. UI не блокируется ни при каком масштабе.",
    meta: "скорость: 1x / 5x / 10x · пауза · шаг",
  },
  {
    no: "04",
    title: "Инспектор пакетов",
    text: "Wireshark-подобный список кадров: разбор Ethernet → VLAN → IP → ICMP/UDP/DHCP/DNS/TCP/HTTP/OSPF, фильтры по протоколам и отброшенным пакетам, причи­ны дропов: ACL, STP, VLAN mismatch, TTL.",
    meta: "захват: в реальном времени",
  },
  {
    no: "05",
    title: "Педагогический движок",
    text: "24 миссии в 11 лабораториях с автопроверкой конечного состояния сети — не последовательности команд. Подсказки, эталонные решения, режим экзамена с таймером и генератор случайных неисправностей (включая OSPF).",
    meta: "автогрейдер · экзамен · поломки",
  },
  {
    no: "06",
    title: "Журнал и снимки",
    text: "Каждая команда попадает в журнал. Снимки состояния (автоматически и вручную) сравниваются диффом по узлам — как git diff, а откат возвращает лабораторию к любому снимку. Экспорт JSON и всех running-config.",
    meta: "диффы · откат · экспорт",
  },
  {
    no: "07",
    title: "Открытый формат",
    text: "Лаборатория — обычный JSON: узлы, связи, конфиги, OSPF, службы, миссии, seed. Сохранение в браузере (IndexedDB), экспорт/импорт файлов, PWA работает офлайн. Ничего проприетарного.",
    meta: "формат v1.2 · MIT / AGPL / CC-BY",
  },
];

const CLI_MATRIX = [
  { area: "Коммутация", items: "VLAN, access/trunk, STP, MAC-таблица, portfast", status: ["ok", "готово"] },
  { area: "Адресация", items: "статический IP, DHCP-клиент (DORA), DHCP-сервер и пулы, аренды", status: ["ok", "готово"] },
  { area: "Маршрутизация", items: "connected/static, AD, маршрут по умолчанию, longest-prefix match", status: ["ok", "готово"] },
  { area: "OSPFv2", items: "hello/смежность, Router-LSA и лавина, SPF-Дейкстра, show ip ospf neighbor/database", status: ["ok", "готово"] },
  { area: "Коммутатор L3", items: "SVI (interface vlan N), ip routing, маршрутизация между VLAN", status: ["ok", "готово"] },
  { area: "Сервисы", items: "DNS (bind9), DHCP (isc-dhcp-server), HTTP (nginx), SSH", status: ["ok", "готово"] },
  { area: "NAT/PAT", items: "static, overload по ACL, таблица трансляций, proxy-ARP", status: ["ok", "готово"] },
  { area: "Безопасность", items: "standard/extended ACL, wildcard, ip access-group in/out", status: ["ok", "готово"] },
  { area: "Диагностика", items: "ping, traceroute, dig/nslookup, ssh/telnet, tcpdump на любом хосте, show-команды, режимы канваса", status: ["ok", "готово"] },
  { area: "Wi-Fi", items: "точка доступа (SSID, WPA2, до 6 клиентов), nmcli на клиентах, воздух-линки на канвасе", status: ["ok", "готово"] },
  { area: "Веб-интерфейсы", items: "браузер оператора: Proxmox VE (:8006), страницы роутеров/файрвола, nginx, JetDirect принтера, честные ошибки сети", status: ["ok", "готово"] },
  { area: "Внешний мир", items: "облако провайдера: DHCP абонентам, DNS 8.8.8.8, HTTP-хосты, NAT-транзит", status: ["ok", "готово"] },
  { area: "EIGRP / BGP", items: "DUAL, AS-path, атрибуты", status: ["later", "фаза 3–4"] },
  { area: "IPv6 / IPsec / VXLAN", items: "SLAAC, туннели, overlay дата-центра", status: ["later", "фаза 4"] },
];

const PHASES = [
  {
    tag: "Фаза 1 · MVP",
    status: "выполнено",
    title: "Первая сеть",
    items: ["DES-ядро в Web Worker", "ПК + коммутатор + роутер", "40+ команд CLI", "ping, ARP, статика", "инспектор пакетов"],
  },
  {
    tag: "Фаза 2 · v1.0",
    status: "выполнено",
    title: "Домашняя лаборатория",
    items: ["DHCP и DNS end-to-end", "NAT/PAT, ACL", "HTTP поверх TCP", "миссии с автопроверкой", "PWA офлайн"],
  },
  {
    tag: "Фаза 3 · v1.5",
    status: "выполнено",
    title: "Динамическая маршрутизация",
    items: ["OSPFv2: hello → LSDB → SPF", "коммутатор L3: SVI и меж-VLAN", "11 лабораторий, 24 миссии", "журнал, снимки, диффы", "экспорт конфигов"],
  },
  {
    tag: "Фаза 4 · v2.0",
    status: "в плане",
    title: "Дата-центр 2.0",
    items: ["EIGRP / BGP, VXLAN/EVPN", "Windows Server (AD)", "100+ устройств, шардинг", "мультиплеер", "LMS-интеграция"],
  },
];

export default function Landing() {
  return (
    <div className="landing">
      <header className="landing-header">
        <Link href="/" className="logo"><span className="logo-mark paper">SA</span> SA Labs</Link>
        <span className="doc-id">SPEC · NL-SIM-2026 · REV 3.0</span>
        <nav>
          <Link href="/docs">Документация</Link>
          <a href="#spec">Спецификация</a>
          <a href="#cli">CLI-матрица</a>
          <a href="#roadmap">Дорожная карта</a>
          <Link href="/app" className="btn-cta">Открыть симулятор</Link>
        </nav>
      </header>

      <section className="hero">
        <div className="hero-inner">
          <div className="hero-tag">Открытый веб-симулятор сетей · ревизия 3.0</div>
          <h1>
            От первого кабеля<br />
            <span className="amber">до OSPF и дата-центра</span> —<br />
            в одном браузере
          </h1>
          <p className="lead">
            SA Labs — симулятор компьютерных сетей с реалистичным CLI Cisco IOS и Linux,
            дискретно-событийным ядром и автоматической проверкой лабораторных.
            DHCP, DNS, NAT, ACL, VLAN, STP, OSPF и HTTP считаются по-настоящему, а не рисуются.
            Без установки, без платных образов — просто откройте вкладку.
          </p>
          <div className="hero-cta">
            <Link href="/app" className="btn-main">Запустить симулятор →</Link>
            <Link href="/docs" className="btn-alt">читать документацию</Link>
          </div>
          <div className="hero-scheme">
            <span className="scheme-cap">SA LABS · ЛАБОРАТОРНЫЙ СТЕНД · МАСШТАБ 1:1</span>
            <HeroScheme />
          </div>
        </div>
      </section>

      <div className="spec-row" id="spec">
        <div className="spec-cell"><div className="v">150<small>+</small></div><div className="k">CLI-команд</div></div>
        <div className="spec-cell"><div className="v">14</div><div className="k">протоколов</div></div>
        <div className="spec-cell"><div className="v">12</div><div className="k">типов устройств</div></div>
        <div className="spec-cell"><div className="v">11</div><div className="k">лабораторий</div></div>
        <div className="spec-cell"><div className="v">24</div><div className="k">миссии с автопроверкой</div></div>
        <div className="spec-cell"><div className="v">0</div><div className="k">установок требуется</div></div>
      </div>

      <section className="section" id="features">
        <div className="section-head"><span className="no">01 /</span><h2>Спецификация</h2></div>
        <p className="section-sub">
          Каждая функция проверяется интеграционным тестом ядра (99 проверок) и сценариями в браузере.
          Никаких «псевдо»-возможностей: если команда напечатана — она выполнена.
        </p>
        <div className="grid-3">
          {FEATURES.map((f) => (
            <div key={f.no} className="feature-card">
              <span className="f-no">§ {f.no}</span>
              <h3>{f.title}</h3>
              <p>{f.text}</p>
              <div className="f-meta">{f.meta}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="section" id="cli">
        <div className="section-head"><span className="no">02 /</span><h2>CLI-матрица</h2></div>
        <p className="section-sub">Что уже работает в ядре и что появится в следующих фазах дорожной карты.</p>
        <table className="cli-matrix">
          <thead>
            <tr><th>Область</th><th>Функционал</th><th>Статус</th></tr>
          </thead>
          <tbody>
            {CLI_MATRIX.map((r) => (
              <tr key={r.area}>
                <td>{r.area}</td>
                <td>{r.items}</td>
                <td><span className={`tag ${r.status[0]}`}>{r.status[1]}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="section" id="roadmap">
        <div className="section-head"><span className="no">03 /</span><h2>Дорожная карта</h2></div>
        <p className="section-sub">18 месяцев от MVP до дата-центра по исходному плану разработки. Фазы 1–2 выполнены.</p>
        <div className="phases">
          {PHASES.map((p, i) => (
            <div key={i} className={`phase-card ${p.status === "выполнено" ? "done" : ""}`}>
              <div className="ph-tag"><span>{p.tag}</span><span className="ph-status">{p.status}</span></div>
              <h3>«{p.title}»</h3>
              <ul>
                {p.items.map((it) => <li key={it}>{it}</li>)}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <footer className="landing-footer">
        <span><b>SA Labs</b> · открытый симулятор сетей · ревизия 2.0</span>
        <span>MIT / AGPL / CC-BY-4.0 · формат лабораторий — открытый JSON</span>
        <span>2026</span>
      </footer>
    </div>
  );
}
