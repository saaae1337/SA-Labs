/* SA Labs — лендинг REV 8.0 «Живая сеть»: тёмная NOC-эстетика,
   интерактивное поле топологии (canvas), терминал-автодемо,
   минималистичная типографика. Контент и факты — без изменений. */
import type { Viewport } from "next";
import Link from "next/link";
import NetField from "@/components/landing/NetField";
import Terminal from "@/components/landing/Terminal";

/* HTML всегда свежий: старый HTML ссылается на хешированные чанки, удалённые новым билдом */
export const dynamic = "force-dynamic";

export const viewport: Viewport = { themeColor: "#07090C" };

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
    no: "07",
    title: "Физическая топология как в Packet Tracer",
    text: "Отдельный физический мир: города → здания → помещения → стойки 42U → передние панели устройств. Кликните здание — увидите серверные и монтажные шкафы; кликните стойку — чертёж с юнитами и LED портов; кликните порт — куда воткнут кабель и где дальний конец. Лоток неразмещённого оборудования: взяли устройство — поставили в стойку.",
    meta: "локации любого уровня · стойки · передние панели · лоток",
  },
  {
    no: "08",
    title: "Педагогический движок",
    text: "34 миссии в 13 лабораториях с автопроверкой конечного состояния сети. Режим экзамена с таймером, генератор случайных неисправностей, журнал команд, снимки состояния с диффом и откатом — как git для вашей сети.",
    meta: "автогрейдер · экзамен · поломки · диффы",
  },
];

const SHELLS = [
  { name: "Cisco IOS 15.x", note: "режимы, сокращения, Tab, «?»" },
  { name: "MikroTik RouterOS 7", note: "дерево меню, /export, фирменный ping" },
  { name: "Linux · iproute2", note: "systemctl, tcpdump, iperf3" },
  { name: "OpenWrt 23.05", note: "uci, LuCI" },
  { name: "Proxmox VE 8.2", note: "qm/pct, ВМ и LXC" },
  { name: "Windows 11", note: "PowerShell, netsh" },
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

const STATS = [
  { v: "200", plus: true, k: "CLI-команд" },
  { v: "14", k: "протоколов" },
  { v: "17", k: "типов устройств" },
  { v: "19", k: "кабелей в каталоге" },
  { v: "10", k: "ОС для установки" },
  { v: "43", k: "миссии с автопроверкой" },
  { v: "268", k: "проверок ядра — 0 падений" },
];

export default function Landing() {
  return (
    <div className="landing">
      <header className="l-header">
        <Link href="/" className="l-logo">
          <span className="l-logo-mark">SA</span>
          <span className="l-logo-name">SA&nbsp;Labs</span>
          <span className="l-led" aria-hidden="true" />
        </Link>
        <span className="l-rev">NL-SIM-2026 · REV 8.0</span>
        <nav>
          <Link href="/docs">Документация</Link>
          <a href="#spec">Спецификация</a>
          <a href="#cli">CLI-матрица</a>
          <a href="#roadmap">Дорожная карта</a>
          <Link href="/app" className="l-btn-cta">Открыть симулятор</Link>
        </nav>
      </header>

      <section className="l-hero">
        <NetField />
        <div className="l-hero-scrim" aria-hidden="true" />
        <div className="l-hero-inner">
          <div className="l-hero-tag">
            <span className="nl-dot" aria-hidden="true" />
            Открытый веб-симулятор сетей · v0.1714
          </div>
          <h1>
            От первого кабеля<br />
            <span className="accent">до стойки 42U</span> —<br />
            сеть как в жизни<span className="l-cursor" aria-hidden="true" />
          </h1>
          <p className="l-lead">
            SA Labs — симулятор компьютерных сетей в браузере: настоящий CLI Cisco IOS,
            MikroTik RouterOS и Linux, дискретно-событийное ядро, которое считает каждый пакет,
            и автопроверка лабораторных. Ставьте ОС на голое железо, поднимайте Proxmox с ВМ
            и контейнерами, соединяйте устройства 19 видами кабелей — и смотрите, как пакет
            проходит от и до.
          </p>
          <div className="l-hero-cta">
            <Link href="/app" className="l-btn-main">Запустить симулятор<span className="arr">→</span></Link>
            <Link href="/docs" className="l-btn-alt">Читать документацию</Link>
          </div>
          <div className="l-hero-hint">
            <b>// сеть позади — живая:</b> курсор — это трафик, клик — ping
          </div>
        </div>
      </section>

      <div className="l-body">
        <div className="l-stats" id="spec">
          {STATS.map((s) => (
            <div key={s.k} className="l-stat">
              <div className="v">{s.v}{s.plus ? <small>+</small> : null}</div>
              <div className="k">{s.k}</div>
            </div>
          ))}
        </div>

        <section className="l-section" id="cli-live">
          <div className="l-term-grid">
            <div>
              <div className="l-sec-head"><span className="no">01 /</span><h2>Живой CLI</h2></div>
              <p className="l-sec-sub">
                Командные строки воспроизведены до деталей: режимы и сокращения Cisco,
                дерево меню RouterOS, iproute2 в Linux — с историей, Tab-дополнением
                и честными ошибками. Ниже — сессия в формате вывода симулятора.
              </p>
              <ul className="l-shells">
                {SHELLS.map((s) => (
                  <li key={s.name}>
                    <span className="l-sh-name">{s.name}</span>
                    <span className="l-sh-note">{s.note}</span>
                  </li>
                ))}
              </ul>
            </div>
            <Terminal />
          </div>
        </section>

        <section className="l-section" id="features">
          <div className="l-sec-head"><span className="no">02 /</span><h2>Спецификация</h2></div>
          <p className="l-sec-sub">
            Каждая функция покрыта интеграционным тестом ядра (268 проверок) и сценариями в браузере.
            Никаких «псевдо»-возможностей: если команда напечатана — она выполнена.
          </p>
          <div className="l-grid">
            {FEATURES.map((f) => (
              <div key={f.no} className="l-feature">
                <span className="f-no">§ {f.no}</span>
                <h3>{f.title}</h3>
                <p>{f.text}</p>
                <div className="f-meta">{f.meta}</div>
              </div>
            ))}
          </div>
        </section>

        <section className="l-section" id="cli">
          <div className="l-sec-head"><span className="no">03 /</span><h2>CLI-матрица</h2></div>
          <p className="l-sec-sub">Что уже работает в ядре и что появится в следующих фазах дорожной карты.</p>
          <div className="l-table-wrap">
            <table className="l-matrix">
              <thead>
                <tr><th>Область</th><th>Функционал</th><th>Статус</th></tr>
              </thead>
              <tbody>
                {CLI_MATRIX.map((r) => (
                  <tr key={r.area}>
                    <td className="area">{r.area}</td>
                    <td>{r.items}</td>
                    <td><span className={`tag ${r.status[0]}`}>{r.status[1]}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="l-section" id="roadmap">
          <div className="l-sec-head"><span className="no">04 /</span><h2>Дорожная карта</h2></div>
          <p className="l-sec-sub">18 месяцев от MVP до дата-центра по исходному плану разработки. Фазы 1–3 выполнены.</p>
          <div className="l-phases">
            {PHASES.map((p, i) => (
              <div key={i} className={`l-phase${p.status === "выполнено" ? " done" : ""}`}>
                <div className="ph-tag"><span>{p.tag}</span><span className="ph-status">{p.status}</span></div>
                <h3>«{p.title}»</h3>
                <ul>
                  {p.items.map((it) => <li key={it}>{it}</li>)}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <footer className="l-footer">
          <span><b>SA Labs</b> · открытый симулятор сетей · v0.1714</span>
          <span>
            MIT · лаборатории — открытый JSON ·{" "}
            <a href="https://github.com/saaae1337/SA-Labs" target="_blank" rel="noopener noreferrer">GitHub ↗</a>
          </span>
          <span>2026</span>
        </footer>
      </div>
    </div>
  );
}
