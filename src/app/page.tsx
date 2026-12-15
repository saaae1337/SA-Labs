/* SA Labs — лендинг «техпаспорт»: тёплая инженерная бумага, чертёжная схема сети.
   Ревизия 7.0 — светлая дизайн-система «Тёплый верстак» + физическая топология. */
import Link from "next/link";

/* HTML всегда свежий: старый HTML ссылается на хешированные чанки, удалённые новым билдом */
export const dynamic = "force-dynamic";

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
        <line key={`v${i}`} x1={i * 55} y1="0" x2={i * 55} y2="300" stroke="#D9D3C1" strokeWidth="0.6" />
      ))}
      {Array.from({ length: 6 }, (_, i) => (
        <line key={`h${i}`} x1="0" y1={i * 60} x2="1100" y2={i * 60} stroke="#D9D3C1" strokeWidth="0.6" />
      ))}
      {/* линки */}
      <line x1="150" y1="150" x2="380" y2="150" stroke="#201D14" strokeWidth="2" />
      <line x1="470" y1="150" x2="690" y2="150" stroke="#201D14" strokeWidth="2" />
      <line x1="780" y1="150" x2="950" y2="150" stroke="#201D14" strokeWidth="2" />
      <line x1="380" y1="230" x2="380" y2="238" stroke="#D9D3C1" strokeWidth="1.4" />
      <line x1="690" y1="230" x2="690" y2="238" stroke="#D9D3C1" strokeWidth="1.4" />
      {/* пакеты */}
      <rect x="240" y="145" width="10" height="10" fill="#9C5B00">
        <animate attributeName="x" values="150;380;150" dur="4s" repeatCount="indefinite" />
      </rect>
      <rect x="540" y="145" width="10" height="10" fill="#2E6D42">
        <animate attributeName="x" values="470;690;470" dur="3.2s" repeatCount="indefinite" />
      </rect>
      <rect x="830" y="145" width="10" height="10" fill="#201D14">
        <animate attributeName="x" values="780;950;780" dur="3.6s" repeatCount="indefinite" />
      </rect>
      {/* узлы */}
      {[
        { x: 105, y: 120, w: 90, h: 60, t: "PC-Вася", s: "linux" },
        { x: 335, y: 120, w: 90, h: 60, t: "SW-1", s: "vlan·stp" },
        { x: 595, y: 120, w: 130, h: 60, t: "MT-1 · hEX", s: "routeros 7 · nat" },
        { x: 860, y: 120, w: 130, h: 60, t: "PVE-1", s: "proxmox ve · vm/ct" },
      ].map((n, i) => (
        <g key={i}>
          <rect x={n.x} y={n.y} width={n.w} height={n.h} fill="#FAF8F1" stroke="#201D14" strokeWidth="1.6" />
          <path d={`M${n.x} ${n.y + 8}V${n.y}H${n.x + 8}`} stroke="#9C5B00" strokeWidth="1.6" fill="none" />
          <path d={`M${n.x + n.w - 8} ${n.y}H${n.x + n.w}V${n.y + 8}`} stroke="#9C5B00" strokeWidth="1.6" fill="none" />
          <rect x={n.x + 8} y={n.y + 8} width="6" height="6" fill="#2E6D42" />
          <text x={n.x + n.w / 2} y={n.y + 32} textAnchor="middle" style={{ font: "600 13px 'IBM Plex Sans', sans-serif", fill: "#201D14" }}>{n.t}</text>
          <text x={n.x + n.w / 2} y={n.y + 48} textAnchor="middle" style={{ font: "400 9px 'IBM Plex Mono', monospace", fill: "#6E6957", letterSpacing: "0.08em" }}>{n.s}</text>
        </g>
      ))}
      {/* аннотации */}
      <text x="150" y="105" style={{ font: "400 9px 'IBM Plex Mono', monospace", fill: "#9C5B00", letterSpacing: "0.1em" }}>ETH0 · DHCP</text>
      <text x="470" y="105" style={{ font: "400 9px 'IBM Plex Mono', monospace", fill: "#9C5B00", letterSpacing: "0.1em" }}>TRUNK VLAN 10,20</text>
      <text x="780" y="105" style={{ font: "400 9px 'IBM Plex Mono', monospace", fill: "#9C5B00", letterSpacing: "0.1em" }}>MASQUERADE · WAN DHCP</text>
      <text x="905" y="215" style={{ font: "400 9px 'IBM Plex Mono', monospace", fill: "#6E6957", letterSpacing: "0.1em" }}>FIG. 01 — ЛАБОРАТОРНЫЙ СТЕНД</text>
    </svg>
  );
}

const FEATURES = [
  {
    no: "01",
    title: "Реализм CLI — три мира",
    text: "Cisco IOS 15.x: режимы user/priv/config, сокращения (conf t, sh ip int br), Tab и «?». MikroTik RouterOS 7: дерево меню (/ip address print), переходы «..» и «/», ping в фирменном формате, /export. Linux: iproute2, systemctl, ethtool, tcpdump, iperf3. Windows 11 и Android — свои оболочки и ошибки.",
    meta: "CLI-команд: 200+ · три оболочки · история и дополнение",
  },
  {
    no: "02",
    title: "Полный стек протоколов",
    text: "Ethernet, ARP, IPv4/ICMP, VLAN 802.1Q, STP с таймерами, DHCP (полный DORA), DNS, NAT/PAT с masquerade, ACL standard/extended, OSPFv2 (hello → LSDB → SPF), TCP-handshake и HTTP, traceroute по TTL. Всё считается по-настоящему в DES-ядре, а не рисуется.",
    meta: "протоколов: 14 · детерминированное ядро",
  },
  {
    no: "03",
    title: "Железо и кабельный цех",
    text: "19 настоящих кабелей: Cat5…Cat8.1, кроссовер, SMF/MMF LC, DAC 10/25/40G, AOC, консольные RJ45→USB, USB-C→Ethernet, шнур IEC C13→C14 к розеткам PDU. Разъём не встанет в чужой порт, длина проверяется по среде, скорость согласуется по слабейшему звену.",
    meta: "разъёмы: RJ45 · SFP+ · QSFP+ · USB · IEC · console",
  },
  {
    no: "04",
    title: "Операционные системы",
    text: "Устройства приходят без ОС: UEFI → установка Debian/Ubuntu/Windows 11/Proxmox VE/Android/DSM/OMV/OpenWrt прямо в терминале. Гипервизор PVE: qm/pct, ВМ и LXC-контейнеры — полноценные узлы сети со своим терминалом и службами.",
    meta: "дистрибутивов: 10 · ВМ и контейнеры живут в сети",
  },
  {
    no: "05",
    title: "Веб-интерфейсы устройств",
    text: "Плавающий браузер оператора: Proxmox VE на :8006 (самоподписанный сертификат — как в жизни), Synology DSM :5000, OpenMediaVault, MikroTik WebFig, LuCI OpenWrt, страницы роутеров/файрвола/камеры/принтера, nginx-сайты. Честные ошибки: timeout, connection refused, «порт закрыт».",
    meta: "браузер открывает только то, что реально слушает порт",
  },
  {
    no: "06",
    title: "Трассировка пакета от и до",
    text: "Путь пакета анимируется по настоящим кабелям: dwell-обработка на каждом хопе — ARP-запрос, решение L2/L3, NAT-трансляция, проверка ACL. Отчёт трассировки показывает полную цепочку с действиями каждого узла и вердиктом «пакет прошёл от и до».",
    meta: "каждый хоп виден · инспектор кадров Wireshark-стиль",
  },
  {
    no: "08",
    title: "Физическая топология как в Packet Tracer",
    text: "Отдельный физический мир: города → здания → помещения → стойки 42U → передние панели устройств. Кликните здание — увидите серверные и монтажные шкафы; кликните стойку — чертёж с юнитами и LED портов; кликните порт — куда воткнут кабель и где дальний конец. Лоток неразмещённого оборудования: взяли устройство — поставили в стойку.",
    meta: "локации любого уровня · стойки · передние панели · лоток",
  },
  {
    no: "07",
    title: "Педагогический движок",
    text: "43 миссии в 12 лабораториях с автопроверкой конечного состояния сети. Режим экзамена с таймером, генератор случайных неисправностей, журнал команд, снимки состояния с диффом и откатом — как git для вашей сети.",
    meta: "автогрейдер · экзамен · поломки · диффы",
  },
];

const CLI_MATRIX = [
  { area: "Коммутация", items: "VLAN, access/trunk, STP, MAC-таблица, portfast", status: ["ok", "готово"] },
  { area: "Адресация", items: "статический IP, DHCP-клиент (DORA), DHCP-сервер и пулы, аренды", status: ["ok", "готово"] },
  { area: "Маршрутизация", items: "connected/static, AD, маршрут по умолчанию, longest-prefix match", status: ["ok", "готово"] },
  { area: "OSPFv2", items: "hello/смежность, Router-LSA и лавина, SPF-Дейкстра, show ip ospf neighbor/database", status: ["ok", "готово"] },
  { area: "RouterOS 7", items: "дерево меню /ip /interface /system, masquerade, dhcp-client add-default-route, /export, ping RouterOS", status: ["ok", "готово"] },
  { area: "OpenWrt 23.05", items: "установка на Raspberry Pi, uci show/set/commit, LuCI на :80", status: ["ok", "готово"] },
  { area: "Proxmox VE 8.2", items: "qm/pct, ВМ и LXC — узлы сети, vmbr0 VLAN-aware, снимки, vzdump, pvesm/pvecm", status: ["ok", "готово"] },
  { area: "Сервисы", items: "DNS (bind9), DHCP (isc-dhcp-server), HTTP (nginx), SSH, SMB/NFS на NAS", status: ["ok", "готово"] },
  { area: "NAT/PAT", items: "static, overload по ACL, masquerade, таблица трансляций, proxy-ARP", status: ["ok", "готово"] },
  { area: "Безопасность", items: "standard/extended ACL, wildcard, ip access-group in/out, зоны WAN/LAN/DMZ", status: ["ok", "готово"] },
  { area: "Диагностика", items: "ping, traceroute, dig/nslookup, ssh/telnet, tcpdump, ethtool, iperf3, режимы канваса", status: ["ok", "готово"] },
  { area: "Wi-Fi", items: "точка доступа (SSID, WPA2, до 6 клиентов), nmcli на клиентах, воздух-линки на канвасе", status: ["ok", "готово"] },
  { area: "Кабельный цех", items: "19 кабелей, разъёмы RJ45/SFP+/QSFP+/USB/IEC, длины по среде, согласование скорости, PDU", status: ["ok", "готово"] },
  { area: "Трассировка", items: "анимация пакета по хопам, dwell-обработка, отчёт от и до", status: ["ok", "готово"] },
  { area: "EIGRP / BGP", items: "DUAL, AS-path, атрибуты", status: ["later", "фаза 4"] },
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
    title: "Офис и филиал",
    items: ["OSPFv2: hello → LSDB → SPF", "коммутатор L3: SVI и меж-VLAN", "журнал, снимки, диффы", "экспорт конфигов"],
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
        <span className="doc-id">SPEC · NL-SIM-2026 · REV 7.0</span>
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
          <div className="hero-tag">Открытый веб-симулятор сетей · ревизия 7.0</div>
          <h1>
            От первого кабеля<br />
            <span className="amber">до стойки в доме</span> —<br />
            как в реальной сети
          </h1>
          <p className="lead">
            SA Labs — симулятор компьютерных сетей с реалистичным CLI Cisco IOS, MikroTik RouterOS
            и Linux, дискретно-событийным ядром и автоматической проверкой лабораторных.
            Логическая топология — схема; физическая — города, здания, монтажные шкафы и стойки:
            провайдер → дата-центр → узлы → города → дома → квартиры. Ставьте ОС на голое железо,
            превращайте сервер в гипервизор Proxmox с ВМ и контейнерами, подключайте 19 видов
            настоящих кабелей и смотрите, как пакет идёт от и до.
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
        <div className="spec-cell"><div className="v">200<small>+</small></div><div className="k">CLI-команд</div></div>
        <div className="spec-cell"><div className="v">14</div><div className="k">протоколов</div></div>
        <div className="spec-cell"><div className="v">17</div><div className="k">типов устройств</div></div>
        <div className="spec-cell"><div className="v">19</div><div className="k">кабелей в каталоге</div></div>
        <div className="spec-cell"><div className="v">10</div><div className="k">ОС для установки</div></div>
        <div className="spec-cell"><div className="v">43</div><div className="k">миссии с автопроверкой</div></div>
        <div className="spec-cell"><div className="v">268</div><div className="k">проверок ядра — 0 падений</div></div>
      </div>

      <section className="section" id="features">
        <div className="section-head"><span className="no">01 /</span><h2>Спецификация</h2></div>
        <p className="section-sub">
          Каждая функция покрыта интеграционным тестом ядра (268 проверок) и сценариями в браузере.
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
        <p className="section-sub">18 месяцев от MVP до дата-центра по исходному плану разработки. Фазы 1–3 выполнены.</p>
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
        <span><b>SA Labs</b> · открытый симулятор сетей · ревизия 7.0</span>
        <span>MIT / AGPL / CC-BY-4.0 · формат лабораторий — открытый JSON</span>
        <span>2026</span>
      </footer>
    </div>
  );
}
