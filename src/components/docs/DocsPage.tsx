"use client";

/* Документация SA Labs — фирменная дизайн-система лендинга «Workbench»:
   фиксированная шапка с мега-меню, липкое оглавление со скролл-спаем
   и фильтром, терминальные блоки кода с копированием, карточки-таблицы,
   callout-подсказки, reveal-анимации секций, живой вордмарк в футере. */

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import Header from "@/components/landing/sa/Header";
import Footer from "@/components/landing/sa/Footer";
import Reveal from "@/components/landing/sa/Reveal";
import Typed from "@/components/landing/sa/Typed";

/* ---------- терминальный блок кода с кнопкой копирования ---------- */
function Code({ title, children }: { title?: string; children: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(children);
      ok = true;
    } catch {
      /* фолбэк для контекстов без Clipboard API */
      try {
        const ta = document.createElement("textarea");
        ta.value = children;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        ta.remove();
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };
  return (
    <div className="sa-doc-code">
      <div className="sa-doc-code-head">
        <span className="sa-doc-code-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="sa-doc-code-title">{title ?? "console"}</span>
        <button type="button" className="sa-doc-code-copy" onClick={copy}>
          <span className="material-symbols-rounded">{copied ? "check" : "content_copy"}</span>
          {copied ? "Скопировано" : "Копировать"}
        </button>
      </div>
      <pre>{children}</pre>
    </div>
  );
}

/* ---------- callout-подсказка ---------- */
function Note({
  kind = "tip",
  title,
  children,
}: {
  kind?: "tip" | "ok" | "warn" | "info";
  title: string;
  children: React.ReactNode;
}) {
  const icon = kind === "ok" ? "check_circle" : kind === "warn" ? "warning" : kind === "info" ? "info" : "lightbulb";
  return (
    <div className={`sa-doc-note kind-${kind}`}>
      <span className="sa-doc-note-ico material-symbols-rounded" aria-hidden="true">
        {icon}
      </span>
      <p>
        <b>{title}</b> {children}
      </p>
    </div>
  );
}

/* ---------- kbd ---------- */
const K = ({ children }: { children: React.ReactNode }) => <span className="kbd">{children}</span>;

/* ---------- оглавление ---------- */
const SECTIONS = [
  { id: "start", no: "01", title: "Быстрый старт" },
  { id: "devices", no: "02", title: "Каталог устройств" },
  { id: "cli-ios", no: "03", title: "CLI Cisco IOS" },
  { id: "cli-linux", no: "04", title: "CLI Linux (ПК и сервер)" },
  { id: "services", no: "05", title: "Службы сервера" },
  { id: "dhcp", no: "06", title: "DHCP: клиент и сервер" },
  { id: "dns", no: "07", title: "DNS: имена в сети" },
  { id: "nat", no: "08", title: "NAT и PAT" },
  { id: "acl", no: "09", title: "ACL: списки доступа" },
  { id: "ospf", no: "10", title: "OSPF: динамическая маршрутизация" },
  { id: "l3switch", no: "11", title: "Коммутатор L3 и меж-VLAN" },
  { id: "diagnostics", no: "12", title: "Диагностика" },
  { id: "missions", no: "13", title: "Миссии и экзамены" },
  { id: "editor", no: "14", title: "Редактор и режимы канваса" },
  { id: "journal", no: "15", title: "Журнал, снимки, экспорт" },
  { id: "format", no: "16", title: "Формат лаборатории (JSON)" },
  { id: "hotkeys", no: "17", title: "Горячие клавиши" },
  { id: "cables", no: "18", title: "Кабели, разъёмы и порты" },
  { id: "power", no: "19", title: "Питание стойки: PDU" },
  { id: "os", no: "20", title: "Операционные системы устройств" },
  { id: "pve", no: "21", title: "Proxmox VE: гипервизор" },
  { id: "ui40", no: "22", title: "Панель управления и контекстное меню" },
  { id: "webui", no: "23", title: "Веб-интерфейсы устройств" },
  { id: "how", no: "24", title: "Как это работает (DES)" },
  { id: "walkthrough", no: "25", title: "Офисная сеть с нуля: сквозной сценарий" },
  { id: "hardware", no: "26", title: "Железо и ресурсы: апгрейд и лимиты" },
  { id: "windows", no: "27", title: "Windows 11 и Windows Server" },
  { id: "city", no: "28", title: "Городская сеть Верхнегорск: большая лаба" },
];

/* заголовок секции */
function H2({ no, children }: { no: string; children: React.ReactNode }) {
  return (
    <h2 className="sa-doc-h2">
      <span className="no">{no}</span>
      {children}
    </h2>
  );
}

export default function DocsPage() {
  const [active, setActive] = useState("start");
  const [filter, setFilter] = useState("");
  const [showTop, setShowTop] = useState(false);
  const navRef = useRef<HTMLDivElement>(null);

  /* скролл-спай: подсветка активного раздела в оглавлении */
  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>(".sa-doc-section"));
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

  /* кнопка «наверх» */
  useEffect(() => {
    const onScroll = () => setShowTop(window.scrollY > 900);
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
    return SECTIONS.filter((s) => s.title.toLowerCase().includes(q) || s.no.includes(q));
  }, [filter]);

  return (
    <div className="sa sa-docs">
      <Header />

      {/* ================= HERO ================= */}
      <section className="sa-docs-hero">
        <div className="sa-container">
          <nav className="sa-docs-crumbs" aria-label="Хлебные крошки">
            <Link href="/">Главная</Link>
            <span className="material-symbols-rounded">chevron_right</span>
            <span>Документация</span>
          </nav>
          <Typed as="h1" className="sa-docs-title" text="Документация SA Labs" speed={24} />
          <p className="sa-docs-lead">
            Всё о симуляторе: от первого кабеля до OSPF, Proxmox и экзаменов. Каждый раздел — про то, как сеть
            работает на самом деле: команды выполняются, пакеты считаются, автогрейдер проверяет результат.
          </p>
          <div className="sa-docs-meta">
            <span className="sa-chip">Симулятор сетей</span>
            <span className="sa-chip">v0.1713</span>
            <span className="sa-chip">Формат лаборатории JSON v1.2</span>
            <span className="sa-chip">28 разделов</span>
          </div>
        </div>
      </section>

      {/* ================= LAYOUT ================= */}
      <div className="sa-container sa-docs-layout">
        {/* --- липкое оглавление --- */}
        <aside className="sa-docs-side" aria-label="Оглавление">
          <div className="sa-docs-side-sticky" ref={navRef}>
            <label className="sa-docs-search">
              <span className="material-symbols-rounded">search</span>
              <input
                type="search"
                placeholder="Поиск по разделам"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                aria-label="Поиск по разделам документации"
              />
            </label>
            <nav className="sa-docs-nav">
              {visible.map((s) => (
                <a key={s.id} href={`#${s.id}`} className={active === s.id ? "active" : ""}>
                  <span className="no">{s.no}</span>
                  {s.title}
                </a>
              ))}
              {visible.length === 0 && <p className="sa-docs-nav-empty">Ничего не найдено</p>}
            </nav>
          </div>
        </aside>

        {/* --- статья --- */}
        <article className="sa-docs-article">
          {/* мобильное оглавление */}
          <details className="sa-docs-toc-mobile">
            <summary>
              <span className="material-symbols-rounded">list</span> Содержание · 28 разделов
            </summary>
            <nav>
              {SECTIONS.map((s) => (
                <a key={s.id} href={`#${s.id}`}>
                  <span className="no">{s.no}</span>
                  {s.title}
                </a>
              ))}
            </nav>
          </details>

          {/* ============ 01 БЫСТРЫЙ СТАРТ ============ */}
          <Reveal>
            <section className="sa-doc-section" id="start">
              <H2 no="01">Быстрый старт</H2>
              <ol>
                <li>
                  Откройте <Link href="/app">симулятор</Link> — загрузится последняя лаборатория.
                </li>
                <li>Выберите лабораторию в левой панели (девять демо-лабораторий с миссиями — от домашней сети до spine-leaf дата-центра).</li>
                <li>Дважды кликните по устройству — откроется терминал внизу.</li>
                <li>Настройте сеть через CLI, наблюдайте пакеты во вкладке «Пакеты».</li>
                <li>Нажмите «Проверить миссии» — автогрейдер прогонит ping/DNS/HTTP-проверки в виртуальном времени.</li>
              </ol>
              <Note title="Совет.">
                <K>Ctrl+K</K> — командная палитра: устройства, добавление узлов, лаборатории и диагностика без мыши.
              </Note>
              <Note kind="info" title="Первый линк.">
                Кнопка «Проложить кабель» → выберите тип кабеля → кликните первое устройство и порт, затем второе.
                Свободные порты подсвечиваются, занятые и несовместимые недоступны.
              </Note>
            </section>
          </Reveal>

          {/* ============ 02 КАТАЛОГ УСТРОЙСТВ ============ */}
          <Reveal>
            <section className="sa-doc-section" id="devices">
              <H2 no="02">Каталог устройств</H2>
              <div className="sa-doc-table">
                <table>
                  <thead>
                    <tr>
                      <th>Устройство</th>
                      <th>CLI</th>
                      <th>Ключевые функции</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr><td>ПК (Linux)</td><td>iproute2-стиль</td><td>ip, ping, dhclient, dig, curl, traceroute, ssh, resolv, cat</td></tr>
                    <tr><td>Сервер (Linux)</td><td>iproute2 + systemctl</td><td>всё как у ПК + службы: sshd, nginx, bind9 (named), dhcpd</td></tr>
                    <tr><td>Raspberry Pi 5 (Linux)</td><td>iproute2 + systemctl</td><td>ставьте Raspberry Pi OS / Ubuntu ARM64 — полноценный мини-сервер: службы, SSH, nginx, аналог Pi-hole через bind9</td></tr>
                    <tr><td>IP-камера (ONVIF)</td><td>busybox прошивки</td><td>из коробки: HTTP 80 (веб-морда с живым кадром), RTSP 554, ONVIF 8899, ip/dhclient, motion, sdcard</td></tr>
                    <tr><td>Коммутатор L2 (Cisco IOS)</td><td>IOS</td><td>VLAN 802.1Q, access/trunk, STP, MAC-таблица, portfast</td></tr>
                    <tr><td>Коммутатор L3 (Cisco IOS)</td><td>IOS</td><td>всё из L2 + SVI (interface vlan N), ip routing, маршрутизация между VLAN, OSPF на SVI, 2×40G QSFP+</td></tr>
                    <tr><td>Роутер (Cisco IOS)</td><td>IOS</td><td>интерфейсы, статика, OSPFv2, DHCP-пулы, NAT/PAT, ACL, traceroute</td></tr>
                    <tr><td>Файрвол (Cisco IOS)</td><td>IOS</td><td>зоны WAN / LAN / DMZ на интерфейсах, политики через ACL, NAT</td></tr>
                    <tr><td>Proxmox VE (гипервизор)</td><td>pve (qm / pct / pvesm)</td><td>ВМ и LXC-контейнеры как узлы сети, бридж vmbr0, снимки, vzdump</td></tr>
                    <tr><td>Точка доступа Wi-Fi</td><td>IOS + ap-команды</td><td>SSID, WPA2-PSK, канал, до 6 клиентов (nmcli на ПК/ноутбуке/телефоне), air-линки пунктиром</td></tr>
                    <tr><td>Сетевой принтер</td><td>JetDirect (ограниченный)</td><td>прошивка всегда готова, HTTP 80 / LPD 515 / RAW 9100, ping, arp</td></tr>
                    <tr><td>Облако провайдера (ISP)</td><td>IOS</td><td>DHCP-пул абонентам, DNS 8.8.8.8/8.8.4.4, HTTP-хосты example.net/example.com — внешний мир</td></tr>
                    <tr><td>PDU стойки</td><td>pdu (show outlets)</td><td>8 розеток C13 + вход C14: гейтинг питания устройств шнуром IEC C13→C14</td></tr>
                    <tr><td>NAS-хранилище</td><td>Linux (DSM/OMV)</td><td>DSM 7.2: веб-морда :5000, SMB/NFS, RAID 5 · или установите OpenMediaVault 7 — свой интерфейс на :80</td></tr>
                  </tbody>
                </table>
              </div>
            </section>
          </Reveal>

          {/* ============ 03 CLI CISCO IOS ============ */}
          <Reveal>
            <section className="sa-doc-section" id="cli-ios">
              <H2 no="03">CLI Cisco IOS</H2>
              <p>
                Поддерживаются режимы <code>user exec → privileged → global config → interface / vlan / dhcp-pool</code>,
                префиксные сокращения (<code>conf t</code>, <code>sh ip int br</code>), автодополнение по <K>Tab</K>,
                контекстная справка по <code>?</code>, история по стрелкам, сохранение конфигурации и откат через reload.
              </p>
              <Code title="Cisco IOS — базовая настройка">{`enable                        ! войти в privileged
configure terminal            ! глобальная конфигурация
hostname R-1
interface gi0/0
  ip address 192.168.1.1 255.255.255.0
  ip nat inside               ! роль интерфейса в NAT
  ip address dhcp             ! получить адрес по DHCP
  ip access-group 100 in      ! применить ACL
  no shutdown
exit
ip route 10.9.0.0 255.255.0.0 10.0.0.2
ip dhcp pool LAN
  network 192.168.10.0 255.255.255.0
  default-router 192.168.10.1
  dns-server 192.168.10.50
  range 192.168.10.100 192.168.10.149
  lease 60
exit
access-list 1 permit 192.168.1.0 0.0.0.255
access-list 100 deny ip any host 192.168.7.50
access-list 100 permit ip any any
ip nat inside source list 1 interface gi0/1 overload
ip nat inside source static 192.168.1.10 203.0.113.20
end
write memory`}</Code>
              <h3>show-команды</h3>
              <Code title="Cisco IOS — show">{`show ip route              show running-config
show ip interface brief    show startup-config
show interfaces [gi0/0]    show arp
show mac address-table     show vlan brief          (коммутатор)
show spanning-tree         show access-lists
show ip nat translations   show ip nat statistics
show ip dhcp binding       show ip dhcp pool
show ip ospf               show ip ospf neighbor
show ip ospf interface     show ip ospf database
show ip protocols          show version
traceroute <цель>          clear ip nat translation *
clear arp                  clear ip dhcp binding *`}</Code>
            </section>
          </Reveal>

          {/* ============ 04 CLI LINUX ============ */}
          <Reveal>
            <section className="sa-doc-section" id="cli-linux">
              <H2 no="04">CLI Linux (ПК и сервер)</H2>
              <Code title="iproute2 и сеть">{`ip addr show                          ip addr add 192.168.1.10/24 dev eth0
ip link set eth0 up|down              ip route add default via 192.168.1.1
ip neigh show|flush                   arp -a
ping <ip|имя> [-c N]                  dhclient eth0   /   dhclient -r
dig <имя> [@сервер]                   nslookup <имя>
resolv add <dns-сервер>               cat /etc/resolv.conf | /etc/hosts
curl http://web.lab/index.html        traceroute <ip|имя>
tcpdump -i eth0 [-c N] [arp|icmp|tcp|udp]
nmcli dev wifi list                   nmcli dev wifi connect <SSID> password <pw>
nmcli dev disconnect                  nmcli dev status
ssh [user@]<ip>                       telnet <ip>
hostname <имя>`}</Code>
              <h3>Система, логи и производительность</h3>
              <Code title="systemd и диагностика">{`iperf3 -s                             ! сервер на порту 5201
iperf3 -c 192.168.1.10 [-t 10]        ! тест скорости по реальному пути
ss                                    ! слушающие сокеты (22/80/53/67/5201)
ps                                    ! процессы (systemd, nginx, sshd…)
journalctl [-u nginx]                 ! журнал службы
hostnamectl                           ! ОС, ядро, платформа
hostnamectl set-hostname web01        ! сменить имя
timedatectl                           ! время, зона, NTP
whoami  ·  ls [-l]  ·  ls /etc`}</Code>
              <Note title="iperf3 считает по-настоящему.">
                Клиент подключается только к узлу, где запущен <code>iperf3 -s</code>, и измеряет узкое место реального
                пути: медь Cat5 покажет ~94 Мбит/с, гигабит — ~940, Wi-Fi — ~280. Это тот же расчёт, что и у анимации
                пакетов на канвасе.
              </Note>
              <Note title="tcpdump.">
                Живой перехват кадров на интерфейсе (или <code>-i any</code>) прямо в терминале: ARP-запросы, DHCP DORA,
                DNS-запросы, TCP-рукопожатия — с таймстампами и длиной кадра. Остановка — <K>Ctrl+C</K>.
              </Note>
              <Note title="SSH.">
                Сессия открывается, если до цели есть L3-маршрут и служба sshd запущена. Внутри сессии вы работаете в
                CLI удалённого устройства; <code>exit</code> возвращает на исходный узел.
              </Note>
            </section>
          </Reveal>

          {/* ============ 05 СЛУЖБЫ СЕРВЕРА ============ */}
          <Reveal>
            <section className="sa-doc-section" id="services">
              <H2 no="05">Службы сервера</H2>
              <p>
                Сервер управляется через systemd-подобный интерфейс. Остановка службы сразу меняет поведение сети: DNS
                перестаёт отвечать, nginx отвергает TCP-соединения (RST), dhcpd молчит.
              </p>
              <Code title="systemctl и службы">{`systemctl list-units
systemctl status nginx
systemctl stop nginx                  systemctl start named
nginx page <текст/HTML>               ! содержимое index.html
named record add web.lab 192.168.10.50
named record del web.lab              named record list
dhcpd range 192.168.10.100 192.168.10.149
dhcpd gateway 192.168.10.1            dhcpd dns 192.168.10.50
dhcpd prefix 24                       dhcpd interface eth0
dhcpd leases`}</Code>
            </section>
          </Reveal>

          {/* ============ 06 DHCP ============ */}
          <Reveal>
            <section className="sa-doc-section" id="dhcp">
              <H2 no="06">DHCP: клиент и сервер</H2>
              <p>
                Реализована полная последовательность DORA: Discover → Offer → Request → Ack — каждый кадр виден в
                инспекторе. Клиент умеет <code>dhclient eth0</code> (и <code>dhclient -r</code> для освобождения),
                сервер отвечает из пула, выдаёт адрес, маску, шлюз и DNS, ведёт таблицу аренд, продлевает их на середине
                срока и отзывает по истечении.
              </p>
              <ul>
                <li><b>Сервер-роутер (IOS):</b> <code>ip dhcp pool LAN</code> → network / default-router / dns-server / range / lease; <code>show ip dhcp binding</code>.</li>
                <li><b>Сервер-Linux:</b> <code>dhcpd range/gateway/dns/prefix/interface</code> + <code>dhcpd leases</code>.</li>
                <li><b>Клиент-роутер (WAN):</b> <code>interface gi0/1 → ip address dhcp</code>.</li>
              </ul>
            </section>
          </Reveal>

          {/* ============ 07 DNS ============ */}
          <Reveal>
            <section className="sa-doc-section" id="dns">
              <H2 no="07">DNS: имена в сети</H2>
              <ul>
                <li>Клиент хранит <code>/etc/resolv.conf</code> (<code>resolv add 8.8.8.8</code>) и кеш; сервер DHCP может прилетать с DNS автоматически.</li>
                <li><code>dig</code>/<code>nslookup</code> шлют UDP-запрос на порт 53; ответ содержит A-запись или NXDOMAIN.</li>
                <li><code>ping web.lab</code> и <code>curl http://web.lab</code> разрешают имя через DNS перед отправкой.</li>
                <li>Записи зоны: <code>named record add web.lab 192.168.10.50</code> на сервере.</li>
              </ul>
            </section>
          </Reveal>

          {/* ============ 08 NAT ============ */}
          <Reveal>
            <section className="sa-doc-section" id="nat">
              <H2 no="08">NAT и PAT</H2>
              <ol>
                <li>Разметьте роли интерфейсов: <code>ip nat inside</code> / <code>ip nat outside</code>.</li>
                <li><b>PAT (overload):</b> <code>access-list 1 permit 192.168.1.0 0.0.0.255</code> → <code>ip nat inside source list 1 interface gi0/1 overload</code>. Каждый поток получает запись в таблице трансляций с таймером.</li>
                <li><b>Статический NAT:</b> <code>ip nat inside source static 192.168.1.10 203.0.113.20</code> — адрес публикуется, роутер отвечает proxy-ARP за него во внешней сети.</li>
                <li>Наблюдение: <code>show ip nat translations</code>, <code>show ip nat statistics</code>, таблица NAT во вкладке «Таблицы».</li>
              </ol>
              <Note title="Реализм.">
                Провайдер не маршрутизирует частные сети: без трансляции обратный трафик не вернётся — это видно в
                инспекторе как «нет маршрута» на внешнем роутере.
              </Note>
            </section>
          </Reveal>

          {/* ============ 09 ACL ============ */}
          <Reveal>
            <section className="sa-doc-section" id="acl">
              <H2 no="09">ACL: списки доступа</H2>
              <Code title="standard и extended ACL">{`! standard (1-99): только источник
access-list 1 permit 192.168.1.0 0.0.0.255
! extended (100-199): протокол, источник, назначение, порт
access-list 100 deny ip any host 192.168.7.50
access-list 100 permit tcp any host 192.168.7.50 eq 80
access-list 100 permit ip any any
! применение
interface gi0/1
  ip access-group 100 in        ! или out`}</Code>
              <p>
                Правила проверяются по порядку, в конце каждого списка — неявный <code>deny any</code>. Отброшенные
                пакеты видны в инспекторе (фильтр «Только отброшенные») с указанием номера ACL и интерфейса. ACL также
                используется как фильтр для PAT-правила.
              </p>
            </section>
          </Reveal>

          {/* ============ 10 OSPF ============ */}
          <Reveal>
            <section className="sa-doc-section" id="ospf">
              <H2 no="10">OSPF: динамическая маршрутизация</H2>
              <p>
                OSPFv2 реализован поверх DES: hello-протокол (5/20 с в сжатом тайминге симуляции), смежность по модели
                point-to-point, Router-LSA с лавинной рассылкой и SPF-Дейкстра. Маршруты устанавливаются с
                административной дистанцией 110 и отображаются в <code>show ip route</code> кодом <code>O</code>
                {" "}(<code>O 172.16.22.0/24 [110/12] via …</code>). Вся сходимость детерминирована: таймеры и порядок
                обработки идут через очередь событий движка.
              </p>
              <Code title="router ospf">{`router ospf 1                          ! запуск процесса (config-router)
router-id 3.3.3.3                      ! идентификатор (по умолчанию — старший IP)
network 10.0.23.0 0.0.0.3 area 0       ! wildcard-маска, как в реальном IOS
network 192.168.30.0 0.0.0.255 area 0
passive-interface gi0/1                ! анонс без hello (для LAN-интерфейсов)
no router ospf 1                       ! снять процесс целиком`}</Code>
              <h3>show-команды OSPF</h3>
              <Code title="show ip ospf …">{`show ip ospf                  ! сводка процесса: Router ID, соседи, LSA
show ip ospf neighbor         ! таблица соседей и состояний (FULL / INIT / 2WAY)
show ip ospf interface brief  ! OSPF на интерфейсах: area, cost, nbrs
show ip ospf database         ! LSDB: Router-LSA каждого узла и его связи
show ip protocols             ! активные протоколы маршрутизации`}</Code>
              <Note title="Смотрите вживую.">
                <code>%OSPF-5-ADJCHG</code> появляется в логе при установке/разрыве смежности; соседа можно «уронить»
                выдернув кабель — маршруты пересчитаются через SPF. Таблица соседей дублируется во вкладке «Таблицы»
                (раздел OSPF).
              </Note>
            </section>
          </Reveal>

          {/* ============ 11 L3 ============ */}
          <Reveal>
            <section className="sa-doc-section" id="l3switch">
              <H2 no="11">Коммутатор L3 и меж-VLAN маршрутизация</H2>
              <p>
                <b>Коммутатор L3</b> — это коммутатор L2 плюс SVI-интерфейсы. Классическая схема «интер-VLAN на одной
                коробке»: порты разводятся по VLAN, создаётся <code>interface vlan N</code> с адресом-шлюзом, включается{" "}
                <code>ip routing</code>. SVI поднимается только тогда, когда в VLAN есть активный (forwarding) порт.
                OSPF можно запускать на SVI — процесс общий с роутерами.
              </p>
              <Code title="интер-VLAN на L3">{`vlan 10
 name MAN
vlan 20
 name SALES
interface gi0/1
 switchport mode access
 switchport access vlan 10
interface vlan 10
 ip address 192.168.10.1 255.255.255.0
interface vlan 20
 ip address 192.168.20.1 255.255.255.0
ip routing                            ! включить маршрутизацию между SVI
show ip route                         ! C 192.168.10.0/24 … Vlan10`}</Code>
            </section>
          </Reveal>

          {/* ============ 12 ДИАГНОСТИКА ============ */}
          <Reveal>
            <section className="sa-doc-section" id="diagnostics">
              <H2 no="12">Диагностика</H2>
              <ul>
                <li><b>ping</b> — по IP и по имени; <code>-c N</code> на Linux; Ctrl+C прерывает.</li>
                <li><b>traceroute</b> — на Linux и в IOS; видны промежуточные хопы по TTL и время отклика.</li>
                <li><b>Инспектор пакетов</b> — разбор всех заголовков, причины дропов: link down, interface down, VLAN mismatch, STP-состояние, TTL exceeded, no route, ACL deny, NAT no translation.</li>
                <li><b>Таблицы</b> — интерфейсы (с ролями NAT и ACL), ARP, MAC, маршруты (включая код O для OSPF), VLAN, DHCP-аренды, NAT-трансляции, списки ACL, OSPF-соседи, службы.</li>
                <li><b>Генератор неисправностей</b> — кнопка «Сломать сеть»: шлюз, интерфейс, VLAN, маршрут, служба, ACL или network-стейтмент OSPF. Найдите и устраните.</li>
                <li><b>Трассировка «от и до»</b> — в инспекторе пакетов кнопка «Проследить путь»: канвас в режиме «М» показывает цепочку узлов с номерами, бегущий пакет и аннотации обработки на каждом хопе (ARP-кэш, выбор маршрута, ACL, NAT, VLAN/STP, доставка).</li>
                <li><b>Браузер оператора</b> — плавающее окно с адресной строкой: веб-интерфейсы устройств доступны только если у них есть IP, питание, ОС и слушающий сервис (PVE на :8006 с предупреждением о самоподписанном сертификате; nginx на :80; страницы управления роутеров и принтера). Иначе — честные ошибки: timeout, connection refused.</li>
              </ul>
            </section>
          </Reveal>

          {/* ============ 13 МИССИИ ============ */}
          <Reveal>
            <section className="sa-doc-section" id="missions">
              <H2 no="13">Миссии и экзамены</H2>
              <p>
                Миссии проверяют <b>конечное состояние сети</b>, а не последовательность команд: ping-проверки (в т.ч.
                отрицательные — «гость не должен пинговать сервер»), DHCP-аренды, DNS-разрешение, HTTP 200, состояние
                служб, наличие ACL/маршрута, NAT-трансляции.
              </p>
              <Note kind="ok" title="Экзамен.">
                Кнопка «Начать экзамен» включает таймер лаборатории и прячет подсказки и эталонные решения. По истечении
                времени выполняется автопроверка с отчётом.
              </Note>
            </section>
          </Reveal>

          {/* ============ 14 РЕДАКТОР ============ */}
          <Reveal>
            <section className="sa-doc-section" id="editor">
              <H2 no="14">Редактор и режимы канваса</H2>
              <ul>
                <li>Добавление устройств из палитры (ПК, сервер, L2, L3, роутер), перетаскивание по канвасу.</li>
                <li>Кабель: кнопка «Проложить кабель» или палитра → клик по двум устройствам; свободные порты выбираются автоматически, занятые — валидируются.</li>
                <li>Зум колесом, панорама фоном, «вписать в экран».</li>
                <li>Клик по кабелю выделяет его; <K>Delete</K> удаляет выделенное.</li>
                <li>Петли L2 обнаруживаются автоматически — STP блокирует избыточный порт.</li>
              </ul>
              <p>
                Шесть режимов топологии — кнопки в HUD над канвасом или клавиши <K>1</K>–<K>6</K>:
              </p>
              <div className="sa-doc-table">
                <table>
                  <thead>
                    <tr><th>Режим</th><th>Что показывает</th></tr>
                  </thead>
                  <tbody>
                    <tr><td><b>Логика (1)</b></td><td>устройства, соединения, длина кабелей, анимация пакетов</td></tr>
                    <tr><td><b>Физика (2)</b></td><td>физический мир как в Packet Tracer: локации (провайдер → ЦОД → узлы → города → дома → квартиры), карточки зданий, чертёж стойки 42U с юнитами и LED портов, передние панели устройств с разъёмами и дальним концом кабеля, лоток неразмещённого оборудования</td></tr>
                    <tr><td><b>Карта (3)</b></td><td>площадки-зоны с магистралями между ними, провис и натяжение кабелей внутри зон</td></tr>
                    <tr><td><b>Рентген (4)</b></td><td>на каждом линке — VLAN/IP его концов (access V10, trunk 10,20, IP-адреса), на устройстве — адрес и бейджи ospf/ip routing</td></tr>
                    <tr><td><b>Маршруты (5)</b></td><td>выберите устройство и введите IP — путь L3 подсветится по хопам (данные из реальных таблиц маршрутизации, не из декора)</td></tr>
                    <tr><td><b>Трафик (6)</b></td><td>толщина и цвет линков по интенсивности кадров за последние 3 виртуальные секунды</td></tr>
                  </tbody>
                </table>
              </div>
            </section>
          </Reveal>

          {/* ============ 15 ЖУРНАЛ ============ */}
          <Reveal>
            <section className="sa-doc-section" id="journal">
              <H2 no="15">Журнал, снимки, экспорт</H2>
              <ul>
                <li><b>Журнал</b> (вкладка справа) — лента всех команд с фильтром: видно, кто и что настраивал.</li>
                <li><b>Снимки состояния</b> — полная копия лаборатории (автоматически каждые 12 команд или вручную). Два снимка можно сравнить диффом конфигураций по узлам — как git diff.</li>
                <li><b>Откат</b> — снимок замещает текущее состояние лаборатории: безопасный «Ctrl+Z» для всей сессии.</li>
                <li><b>Экспорт JSON</b> — текущая лаборатория в открытый формат (импорт из файла тоже доступен).</li>
                <li><b>Экспорт конфигов</b> — running-config всех устройств одним текстовым файлом (перенос на реальное оборудование).</li>
                <li><b>Настройки</b> — размер шрифта терминала, решётка канваса, анимация пакетов; сохраняются в браузере.</li>
              </ul>
            </section>
          </Reveal>

          {/* ============ 16 ФОРМАТ ============ */}
          <Reveal>
            <section className="sa-doc-section" id="format">
              <H2 no="16">Формат лаборатории (JSON v1.2)</H2>
              <Code title="lab-nat-inet.json">{`{
  "version": "1.2",
  "meta": { "id": "lab-nat-inet", "title": "…", "difficulty": "advanced",
            "tags": ["nat"], "examMinutes": 20 },
  "simulation": { "seed": 2026 },
  "nodes": [
    { "id": "r-nat", "type": "router", "position": { "x": 540, "y": 170 },
      "config": {
        "hostname": "R-NAT",
        "interfaces": [
          { "name": "Gi0/0", "ip": "192.168.1.1", "prefix": 24, "nat": "inside" },
          { "name": "Gi0/1", "ip": "203.0.113.2", "prefix": 24, "nat": "outside" }
        ],
        "routes": [{ "dest": "0.0.0.0", "mask": "0.0.0.0", "nextHop": "203.0.113.1" }],
        "acls": { "1": [{ "action": "permit", "proto": "ip",
                          "src": "192.168.1.0", "srcWc": "0.0.0.255",
                          "dst": "0.0.0.0", "dstWc": "255.255.255.255" }] },
        "natOverload": { "acl": 1, "outsideIf": "Gi0/1" },
        "natStatic": [{ "local": "192.168.1.10", "global": "203.0.113.20" }],
        "dhcpPools": [{ "id": "LAN", "network": "192.168.10.0", "mask": "255.255.255.0",
                        "defaultRouter": "192.168.10.1", "dnsServer": "192.168.10.50" }]
      }
    },
    { "id": "srv-1", "type": "server",
      "config": { "services": {
        "sshd": { "running": true },
        "nginx": { "running": true, "index": "<h1>It works</h1>" },
        "named": { "running": true, "records": { "web.lab": "192.168.10.50" } },
        "dhcpd": { "running": true, "interface": "eth0", "start": "…", "end": "…",
                   "prefix": 24, "gateway": "…", "dns": "…" } } } }
  ],
  "links": [{ "id": "l1", "from": "pc-1:eth0", "to": "sw-1:Gi0/1", "length": 5 }],
  "missions": [{ "id": "m1", "title": "…", "checks": [{ "type": "ping", "from": "pc-1", "to": "8.8.8.8" }], "hints": ["…"] }]
}`}</Code>
              <p>
                Типы проверок миссий: <code>ping</code> (с <code>expect: &quot;fail&quot;</code>), <code>iface-up</code>,{" "}
                <code>ip-in-subnet</code>, <code>route-exists</code>, <code>vlan-access</code>,{" "}
                <code>vlan-trunk-allows</code>, <code>ospf-neighbor-count</code>, <code>ip-routing-enabled</code>,{" "}
                <code>dhcp-lease</code>, <code>dns-resolves</code>, <code>http-ok</code>, <code>service-state</code>,{" "}
                <code>acl-present</code>, <code>nat-translation</code>.
              </p>
            </section>
          </Reveal>

          {/* ============ 17 ГОРЯЧИЕ КЛАВИШИ ============ */}
          <Reveal>
            <section className="sa-doc-section" id="hotkeys">
              <H2 no="17">Горячие клавиши</H2>
              <div className="sa-doc-table">
                <table>
                  <thead>
                    <tr><th>Клавиши</th><th>Действие</th></tr>
                  </thead>
                  <tbody>
                    <tr><td><K>Ctrl+K</K></td><td>командная палитра</td></tr>
                    <tr><td><K>Ctrl+S</K></td><td>сохранить лабораторию</td></tr>
                    <tr><td><K>Пробел</K></td><td>пауза / пуск симуляции</td></tr>
                    <tr><td><K>Delete</K></td><td>удалить выбранное устройство/кабель</td></tr>
                    <tr><td><K>Esc</K></td><td>отмена режима кабеля / закрыть палитру</td></tr>
                    <tr><td><K>Tab</K>, <code>?</code></td><td>автодополнение и справка в терминале</td></tr>
                    <tr><td><K>↑ ↓</K></td><td>история команд</td></tr>
                    <tr><td><K>Ctrl+C</K></td><td>прервать ping в терминале</td></tr>
                    <tr><td><K>T</K></td><td>терминал выбранного устройства</td></tr>
                    <tr><td><K>F</K></td><td>вписать всю топологию в экран</td></tr>
                  </tbody>
                </table>
              </div>
            </section>
          </Reveal>

          {/* ============ 18 КАБЕЛИ ============ */}
          <Reveal>
            <section className="sa-doc-section" id="cables">
              <H2 no="18">Кабели, разъёмы и порты</H2>
              <p>
                У каждого устройства — физические порты с конкретным разъёмом. Кабель подходит только в совместимый
                разъём: RJ45 в RJ45, SFP+ в SFP+, QSFP+ только в QSFP+, консольный — из USB-A/USB-C в console-порт
                Cisco. Кабель с другим разъёмом «не воткнётся»: в окне выбора порта несовместимые разъёмы подсвечены
                серым с перечёркиванием, а движок всё равно отклонит соединение с объяснением. Шнур питания и
                консольный можно втыкать любым концом. Длина сегмента считается по расстоянию на канвасе (≈1 м на
                12 px) и проверяется по пределу среды передачи. На пластине устройства — LED-полоска портов: зелёный —
                link up, янтарный — кабель воткнут без линка, серый — свободен.
              </p>
              <div className="sa-doc-table">
                <table>
                  <thead>
                    <tr><th>Кабель</th><th>Разъёмы</th><th>Скорость</th><th>Максимум</th><th>Назначение</th></tr>
                  </thead>
                  <tbody>
                    <tr><td>UTP Cat5</td><td>RJ45 ⇄ RJ45</td><td>100 Мбит/с</td><td>100 м</td><td>устаревший 100BASE-TX</td></tr>
                    <tr><td>UTP Cat5e</td><td>RJ45 ⇄ RJ45</td><td>1 Гбит/с</td><td>100 м</td><td>базовая офисная витая пара</td></tr>
                    <tr><td>UTP Cat6 / Cat6a</td><td>RJ45 ⇄ RJ45</td><td>1 / 10 Гбит/с</td><td>100 м</td><td>серверные и агрегирующие линии</td></tr>
                    <tr><td>S/FTP Cat7</td><td>RJ45 ⇄ RJ45</td><td>10 Гбит/с</td><td>100 м</td><td>экранированная пара, защита от наводок</td></tr>
                    <tr><td>S/FTP Cat8.1</td><td>RJ45 ⇄ RJ45</td><td>25 Гбит/с</td><td>30 м</td><td>25/40GBASE-T стойка-сервер; на 1G/10G-портах — как Cat6a</td></tr>
                    <tr><td>UTP Cat5e кроссовер</td><td>RJ45 ⇄ RJ45</td><td>1 Гбит/с</td><td>100 м</td><td>перекрёстная обжимка TX↔RX для PC-PC; Auto-MDIX распрямляет</td></tr>
                    <tr><td>Одномод SMF (LC)</td><td>SFP+ ⇄ SFP+</td><td>10 Гбит/с</td><td>10 км</td><td>10GBASE-LR: межздание и campus</td></tr>
                    <tr><td>Одномод SMF ER (LC)</td><td>SFP+ ⇄ SFP+</td><td>10 Гбит/с</td><td>40 км</td><td>10GBASE-ER: городские площадки</td></tr>
                    <tr><td>Многомод MMF OM3 (LC)</td><td>SFP+ ⇄ SFP+</td><td>10 Гбит/с</td><td>300 м</td><td>10GBASE-SR: внутри здания</td></tr>
                    <tr><td>Многомод MMF OM4 (LC)</td><td>SFP+ ⇄ SFP+</td><td>10 Гбит/с</td><td>400 м</td><td>10GBASE-SR на OM4: межэтажные магистрали</td></tr>
                    <tr><td>DAC twinax (SFP+)</td><td>SFP+ ⇄ SFP+</td><td>10 Гбит/с</td><td>3 м</td><td>дешёвый внутри-стоечный линк</td></tr>
                    <tr><td>AOC (SFP+)</td><td>SFP+ ⇄ SFP+</td><td>10 Гбит/с</td><td>100 м</td><td>активная оптическая сборка</td></tr>
                    <tr><td>DAC SFP28 25G</td><td>SFP/SFP28 ⇄ SFP/SFP28</td><td>25 Гбит/с</td><td>3 м</td><td>слот SFP28 принимает и SFP+ — скорость по слабейшему</td></tr>
                    <tr><td>DAC QSFP+ 40G</td><td>QSFP+ ⇄ QSFP+</td><td>40 Гбит/с</td><td>5 м</td><td>40GBASE-CR4; в SFP+ физически не входит</td></tr>
                    <tr><td>Консольный RJ45→USB-A</td><td>USB-A ⇄ Console</td><td>—</td><td>5 м</td><td>управление Cisco через терминал ПК (команда <code>console</code>)</td></tr>
                    <tr><td>Консольный RJ45→USB-C</td><td>USB-C ⇄ Console</td><td>—</td><td>3 м</td><td>тот же rollover для современных ноутбуков</td></tr>
                    <tr><td>USB-C → RJ45 адаптер</td><td>USB-C ⇄ RJ45</td><td>1 Гбит/с</td><td>2 м</td><td>сетевая карта в USB-C: телефон/ультрабук получает проводную сеть</td></tr>
                    <tr><td>Шнур питания IEC C13→C14</td><td>C13 ⇄ C14</td><td>—</td><td>15 м</td><td>220В от розетки PDU к входу БП; розетка off — устройство обесточено</td></tr>
                  </tbody>
                </table>
              </div>
              <Note title="Согласование.">
                Скорость линка = минимум из возможностей двух портов и кабеля (Cat5 в 1G-портах даст 100 Мбит/с;{" "}
                <code>DAC-40G</code> в SFP+ не встанет). Проверить линк: <code>show interfaces status</code> на
                коммутаторе, <code>ethtool eth0</code> и <code>lspci</code> на Linux,{" "}
                <code>show cdp neighbors</code> — кто подключён к соседним портам.
              </Note>
            </section>
          </Reveal>

          {/* ============ 19 PDU ============ */}
          <Reveal>
            <section className="sa-doc-section" id="power">
              <H2 no="19">Питание стойки: PDU</H2>
              <p>
                У сетевых устройств есть вход БП IEC C14 (<code>PS1</code>), у PDU — 8 розеток C13 и вход C14.
                Соедините шнуром питания розетку PDU с входом БП устройства — и розетка начнёт управлять питанием:
                выключение PDU обесточивает все подключённые устройства (порты падают, службы останавливаются),
                повторное включение PDU устройства сами не поднимает — включайте вручную, wake-on-AC не эмулируется.
                Ноутбук и телефон работают от батареи и PDU им не нужны. Состояние розеток: <code>show outlets</code> в
                терминале PDU.
              </p>
            </section>
          </Reveal>

          {/* ============ 20 ОС ============ */}
          <Reveal>
            <section className="sa-doc-section" id="os">
              <H2 no="20">Операционные системы устройств</H2>
              <p>
                Новые ПК, ноутбуки, телефоны и серверы появляются «голой железякой»: терминал показывает экран UEFI без
                загрузочного устройства. Установите ОС: двойной клик по устройству → вкладка «Система» → выберите
                дистрибутив (или правый клик → «Установка ОС»). Установка занимает несколько виртуальных секунд и идёт
                в терминале.
              </p>
              <ul>
                <li><b>Linux</b> (Debian 12, Ubuntu 24.04) — полный iproute2-набор: ip, ping, dhclient, dig, curl, traceroute, ssh, systemctl + службы.</li>
                <li><b>Windows 11</b> — cmd.exe: ipconfig [/all|/renew], ping [-n], tracert, nslookup, route print, arp -a, systeminfo.</li>
                <li><b>Android 15</b> — оболочка телефона: ping, ip, curl (сеть через USB-C→Ethernet адаптер).</li>
                <li><b>Raspberry Pi OS 12 / Ubuntu ARM64</b> (только Raspberry Pi) — как Linux-сервер: systemd-службы, nginx, bind9 — из Pi получается DNS-узел а-ля Pi-hole.</li>
                <li><b>OpenMediaVault 7</b> (NAS) — вторая ОС хранилища: веб-интерфейс на :80 (тогда как DSM слушает :5000).</li>
                <li><b>Proxmox VE 8.2</b> (только сервер) — превращает сервер в гипервизор: см. раздел 21.</li>
                <li><b>Прошивки из коробки</b> — принтер (JetDirect) и IP-камера (IPCAM 4.36) уже готовы к работе: ОС не ставится, HTTP отвечает сразу.</li>
              </ul>
              <p>
                Питание — реалистичное: <code>poweroff</code> в CLI или кнопка в панели гасит устройство (порты падают,
                службы останавливаются). Включение поднимает конфигурацию из сохранённой — как настоящая загрузка. У
                устройств IOS «перезагрузка» = загрузка из startup-config.
              </p>
            </section>
          </Reveal>

          {/* ============ 21 PROXMOX ============ */}
          <Reveal>
            <section className="sa-doc-section" id="pve">
              <H2 no="21">Proxmox VE: гипервизор, ВМ и контейнеры</H2>
              <p>
                Установите на сервер Proxmox VE (или возьмите готовый узел из палитры «Сервер с Proxmox VE»). Узел
                получает физические порты eno1/eno2 (1G RJ45) и eno3 (10G SFP+), VLAN-aware бридж <code>vmbr0</code> и
                mgmt-адрес (задаётся в JSON или через конфиг). Внутри создаются полноценные гости — они появляются в
                сети как обычные узлы: у них свой терминал, службы, ARP и MAC-таблица.
              </p>
              <h3>CLI гипервизора</h3>
              <Code title="pve — qm / pct / pvesm">{`pveversion                    # версия PVE
qm list                       # таблица ВМ: VMID, имя, статус, память
pct list                      # LXC-контейнеры
qm create 102 --name web --cores 2 --memory 2048 --net0 virtio,bridge=vmbr0,tag=1
pct create 103 --name cache --rootfs 8 --net0 name=eth0,bridge=vmbr0
qm start 102 | qm stop 102 | qm shutdown 102 | qm destroy 102
qm console 102                # консоль ВМ прямо в терминале узла (выход: exit)
pct enter 103                 # вход в контейнер
qm snapshot 102 pre-upgrade   # снимок ВМ (CT — только в выключенном состоянии)
qm snapshots 102              # список снимков
qm rollback 102 pre-upgrade   # откат (гость должен быть остановлен)
vzdump 102                    # резервная копия гостя в local
pvesm status                  # хранилища local / local-lvm
pvecm status                  # кластер
ip a / ip route               # сеть узла (mgmt на vmbr0)
systemctl list-units          # pveproxy (Web UI 8006), pvedaemon…`}</Code>
              <Note title="Сеть гостей.">
                ВМ/CT подключается к <code>vmbr0</code> (tap-порт, access в VLAN тега; тег &gt; 1 — тегированный трафик
                802.1Q). Физический eno1 — транк. Трафик гостя виден в инспекторе пакетов: eth0 → tap → vmbr0 → eno1 →
                кабель. Бридж участвует в STP наравне с коммутаторами.
              </Note>
              <p>
                Панель управления узлом (двойной клик → вкладка «Proxmox») дублирует CLI: сводка хранилищ, список
                гостей с кнопками Запуск/Стоп/Консоль/Снимок/Бэкап/Удалить, чипы снимков с быстрым откатом, таблица
                резервных копий и мастер создания ВМ и контейнеров (vCPU, RAM, диск, VLAN-тег, службы). Лаборатория
                «Офис на Proxmox» показывает всё это в сборке: PVE-1, ВМ с nginx, контейнер, офисный ПК.
              </p>
            </section>
          </Reveal>

          {/* ============ 22 ПАНЕЛЬ УПРАВЛЕНИЯ ============ */}
          <Reveal>
            <section className="sa-doc-section" id="ui40">
              <H2 no="22">Панель управления и контекстное меню</H2>
              <ul>
                <li><b>Двойной клик по устройству</b> — плавающая панель управления: перетаскивается за шапку и растягивается за угол под ваши нужды. Вкладки: Обзор (аппаратура, действия), Порты (разъёмы, кабели, пиры), Таблицы (ARP/MAC/маршруты/VLAN), Службы (кнопки systemctl), Система (ОС и питание), Proxmox.</li>
                <li><b>Правый клик по устройству</b> — меню: терминал, панель, «кабель отсюда», установка ОС, управление гостями Proxmox, питание, переименование, удаление.</li>
                <li><b>Правый клик по канвасу</b> — добавить устройство (ПК/ноутбук/телефон/сервер/PVE/коммутаторы/роутер/файрвол/PDU), проложить кабель, экспорт.</li>
                <li><b>Прокладка кабеля</b> — выберите тип кабеля в баннере (каталог с характеристиками), кликните устройство, выберите конкретный порт из списка (занятые порты помечены), затем второй порт. Несовместимый разъём или превышенная длина отклоняются с причиной.</li>
                <li><b>Пространство</b> — панель устройств сворачивается в рельсу (кнопка «Устройства» в шапке), правая панель скрывается, высота терминалов тянется мышью и сворачивается двойным кликом по разделителю.</li>
              </ul>
            </section>
          </Reveal>

          {/* ============ 23 ВЕБ-ИНТЕРФЕЙСЫ ============ */}
          <Reveal>
            <section className="sa-doc-section" id="webui">
              <H2 no="23">Веб-интерфейсы устройств</H2>
              <p>
                У многих устройств есть собственный веб-интерфейс — как в жизни: правый клик → «Веб-интерфейс
                (браузер)» открывает плавающий браузер оператора. Страница появится только если у устройства есть IP,
                питание и слушающий HTTP-порт — иначе честная ошибка браузера (timeout / refused / unresolved).
              </p>
              <div className="sa-doc-table">
                <table>
                  <thead>
                    <tr><th>Устройство / ОС</th><th>Адрес</th><th>Что внутри</th></tr>
                  </thead>
                  <tbody>
                    <tr><td>Proxmox VE</td><td className="mono">https://ip:8006</td><td>Web UI PVE: сводка, гости, снимки, бэкапы</td></tr>
                    <tr><td>NAS · DSM 7.2</td><td className="mono">http://ip:5000</td><td>Обзор, хранилище RAID 5, общие папки, службы</td></tr>
                    <tr><td>NAS · OpenMediaVault 7</td><td className="mono">http://ip</td><td>Диски SMART, том data, службы, пользователи</td></tr>
                    <tr><td>IP-камера</td><td className="mono">http://ip</td><td>Живой кадр (день/ночь), профили потока main/sub, RTSP-URL, детекция движения, SD-карта</td></tr>
                    <tr><td>Роутер / коммутатор / файрвол</td><td className="mono">http://ip</td><td>Встроенные страницы управления (зоны, порты)</td></tr>
                    <tr><td>Принтер JetDirect</td><td className="mono">http://ip</td><td>Статус, тонер, службы печати</td></tr>
                    <tr><td>Точка доступа</td><td className="mono">http://ip</td><td>SSID, WPA2, клиенты, канал</td></tr>
                    <tr><td>Сервер / Raspberry Pi с nginx</td><td className="mono">http://ip</td><td>Страница веб-сервера (содержимое правится в «Службах»)</td></tr>
                    <tr><td>Облако провайдера</td><td className="mono">http://example.net</td><td>Внешние HTTP-хосты через WAN</td></tr>
                  </tbody>
                </table>
              </div>
              <Note title="curl-знакомство.">
                Все эти страницы отвечают и через <code>curl</code> из терминала: HTTP-транзакция (TCP-рукопожатие,
                GET, ответ) полностью симулируется и видна в tcpdump.
              </Note>
            </section>
          </Reveal>

          {/* ============ 24 DES ============ */}
          <Reveal>
            <section className="sa-doc-section" id="how">
              <H2 no="24">Как это работает (DES)</H2>
              <p>
                Ядро — дискретно-событийная симуляция: события («пакет прибыл на порт», «истёк таймер STP», «истекла
                аренда DHCP») лежат в min-heap по виртуальному времени; между событиями время «прыгает». Каждое
                устройство — конечный автомат с таблицами состояния (MAC, ARP, маршруты, NAT, аренды, STP). Случайность
                (задержки обработки, выбор порта) — из детерминированного PRNG с сидом лаборатории: один seed и одни
                действия дают один результат.
              </p>
              <ul>
                <li>Пакет: формирование → propagation (длина кабеля) → сериализация → обработка получателем.</li>
                <li>Транзит через роутер: TTL → ACL in → маршрут → NAT → ACL out → ARP → отправка.</li>
                <li>STP: пересчёт Дейкстрой от корневого моста, порты проходят listening → learning → forwarding.</li>
                <li>OSPF: hello → смежность → Router-LSA лавиной → LSDB → SPF-Дейкстра → маршруты [110/cost] в таблицу.</li>
                <li>DES живёт в Web Worker и не блокирует интерфейс; обмен — сообщениями.</li>
              </ul>
            </section>
          </Reveal>

          {/* ============ 25 Сквозной сценарий ============ */}
          <Reveal>
            <section className="sa-doc-section" id="walkthrough">
              <H2 no="25">Офисная сеть с нуля: сквозной сценарий</H2>
              <p>
                Этот раздел — полная сборка «как в жизни»: от площадки и стойки до работающего интернета
                на рабочем месте. Делайте строго по шагам — каждый шаг проверяется, и если что-то не
                работает, вы увидите где именно сломалось.
              </p>
              <h3 className="sa-doc-h3">Шаг 1. Площадка и стойка</h3>
              <ul>
                <li>Режим «Физика» → «Добавить площадку» → тип «Офис». Внутри офиса — «Серверная».</li>
                <li>Добавьте в серверную <b>PDU</b> и <b>ИБП</b> (раздел «Специализированные»). Вход ИБП (C14) — шнуром питания к PDU, либо ИБП сразу в «стену» (питание включено по умолчанию).</li>
                <li>В стойку ИБП: розетки <code>out1</code>→коммутатор, <code>out2</code>→сервер, <code>out3</code>→роутер. Силовые кабели: C13→C14, втыкаются любым концом.</li>
              </ul>
              <h3 className="sa-doc-h3">Шаг 2. Ядро сети</h3>
              <ul>
                <li><b>Роутер</b> (или MikroTik): Gi0/0 — WAN к «Облаку провайдера» (медь Cat5e, 5–10 м), Gi0/1 — LAN.</li>
                <li><b>Коммутатор L2</b>: Gi0/1 ← роутер Gi0/1. Кабель: Cat5e/Cat6 до 3 м внутри стойки.</li>
                <li>Проверьте гейтинг: <code>show ups</code> на ИБП — видно, кто подключён к какой розетке. Выключите <code>ups outlet out1 off</code> — коммутатор обесточится. Верните <code>on</code>.</li>
              </ul>
              <h3 className="sa-doc-h3">Шаг 3. VLAN и адресация</h3>
              <ul>
                <li>На коммутаторе (терминал, IOS): <code>vlan 10</code> (офис) и <code>vlan 20</code> (гости); порты ПК — access в свой VLAN; порт к роутеру — trunk: <code>switchport mode trunk</code>.</li>
                <li>На канвасе trunk-линк рисуется <b>двумя параллельными линиями</b>, а в подписи появляется «· TRUNK». Легенда цветов — слева внизу.</li>
                <li>На роутере: сабинтерфейсы <code>interface Gi0/1.10 / encapsulation dot1Q 10 / ip address 10.10.10.1 255.255.255.0</code> и аналогично для VLAN 20.</li>
              </ul>
              <h3 className="sa-doc-h3">Шаг 4. DHCP, NAT, интернет</h3>
              <ul>
                <li>Роутер: <code>ip dhcp pool OFFICE / network 10.10.10.0 255.255.255.0 / default-router 10.10.10.1</code>.</li>
                <li>NAT: <code>access-list 1 permit 10.10.10.0 0.0.0.255</code> → <code>ip nat inside source list 1 interface Gi0/0 overload</code>; порты LAN — <code>ip nat inside</code>, WAN — <code>ip nat outside</code>.</li>
                <li>ПК: вкладка «Система» → «Получить адрес по DHCP» (или в Linux <code>dhclient eth0</code>). В «Пакетах» увидите DORA: Discover → Offer → Request → Ack.</li>
                <li>Проверка: <code>ping 8.8.8.8</code>, затем <code>ping google.com</code> (нужен DNS — добавьте <code>ip name-server 8.8.8.8</code>).</li>
              </ul>
              <h3 className="sa-doc-h3">Шаг 5. Wi-Fi и сервер</h3>
              <ul>
                <li><b>Точка доступа</b>: Gi0/1 → access-порт VLAN 20 свитча. На ноутбуке: «Подключиться к Wi-Fi» → SSID SA-Labs-WiFi, пароль спросит (по умолчанию 8+ символов задаёте вы: <code>ap wpa2 &lt;пароль&gt;</code>).</li>
                <li><b>Сервер</b> с Debian: nginx поднимите в «Службах» (<code>systemctl start nginx</code>), IP статикой или DHCP-резервом.</li>
                <li>Браузер оператора (кнопка «Веб-интерфейс») → <code>http://10.10.10.100</code> — страница сервера. Тот же URL откройте в <b>Edge внутри Windows-ПК</b> — из виртуального десктопа.</li>
              </ul>
              <h3 className="sa-doc-h3">Шаг 6. Диагностика неисправностей</h3>
              <ul>
                <li>Кнопка «Сломать сеть» вносит случайные аварии (обрыв линка, VLAN-мисматч, ACL, погасший порт).</li>
                <li>Смотрите: цвет линка на канвасе (красный пунктир — down), «Пакеты» (крестик — кадр отброшен, в инспекторе — причина), журнал «Лог».</li>
                <li>Режим «Маршруты»: traceroute покажет хоп, где пакет умер, и что происходило на каждом узле.</li>
              </ul>
              <Note kind="tip" title="Порядок работы">
                Сохраняйте лабу после каждого рабочего этапа (Ctrl+S). Снимок в «Журнале» — страховка:
                откат вернёт конфигурацию всех устройств к моменту снимка.
              </Note>
            </section>
          </Reveal>

          {/* ============ 26 Железо и ресурсы ============ */}
          <Reveal>
            <section className="sa-doc-section" id="hardware">
              <H2 no="26">Железо и ресурсы: апгрейд и лимиты</H2>
              <p>
                У каждого устройства — настоящая аппаратная спецификация (раздел «Железо» в окне устройства):
                процессор, память, диск, порты. Ресурсы <b>конечны</b> и всё связано: невозможно «создать 10000 ВМ
                с терабайтом ОЗУ» на слабом узле — движок откажет, как настоящий гипервизор.
              </p>
              <h3 className="sa-doc-h3">Замена комплектующих</h3>
              <ul>
                <li>Окно устройства → вкладка «Железо»: выберите CPU (от Celeron G5905 до EPYC 7302P), планку ОЗУ (2–128 ГБ), накопитель (HDD/SSD/NVMe до 4 ТБ), видеокарту.</li>
                <li>Апгрейд сохраняется в лаборатории (экспортируется вместе с JSON) и мгновенно влияет на: <code>lscpu</code>, <code>free</code>, <code>lsblk</code>, <code>df</code>, лимиты Proxmox и скорость обработки кадров.</li>
                <li>Это и есть «пересборка ПК»: старый Celeron с 4 ГБ можно превратить в рабочую станцию на Ryzen 9 — или наоборот, чтобы прочувствовать, как тормозит слабый роутер.</li>
              </ul>
              <h3 className="sa-doc-h3">Ресурсы Proxmox: что считает движок</h3>
              <ul>
                <li><b>ОЗУ узла</b> = сумма памяти <i>запущенных</i> гостей. Запуск ВМ отклоняется, если свободной памяти не хватает: <code>qm start 101</code> вернёт START_ERROR с цифрами.</li>
                <li><b>Диск</b> = базовая система (12 ГиБ) + диски всех гостей + бэкапы vzdump. <code>qm create --disk 2000</code> на узле с 64 ГиБ накопителем не пройдёт, если места нет.</li>
                <li>Ядра: гость не может запросить больше vCPU, чем есть на узле; oversubscribe CPU допустим (как в жизни), ОЗУ — нет.</li>
                <li><code>qm status 101 --verbose</code> показывает живые (детерминированные по виртуальному времени) CPU/RAM и uptime гостя; панель Summary — те же данные графиками.</li>
              </ul>
              <h3 className="sa-doc-h3">Иерархия питания</h3>
              <ul>
                <li>Цепь: ИБП (вход C14) → розетки C13 → входы БП устройств. PDU добавляет ещё 8 розеток.</li>
                <li>Выключение розетки или обесточивание PDU каскадом гасит устройства; ноутбук и телефон живут от батареи.</li>
                <li>Нагрузка ИБП считается по типам подключённых устройств (сервер ≈ 350 ВА, NAS ≈ 120, свитч ≈ 60) — автономность на батарее зависит от неё.</li>
              </ul>
              <Note kind="warn" title="Важно">
                Апгрейд узла Proxmox не пройдёт, если вы пытаетесь урезать ОЗУ/диск ниже занятого
                запущенными гостями. Остановите гостей или выберите комплектующее большего объёма.
              </Note>
            </section>
          </Reveal>

          {/* ============ 27 Windows ============ */}
          <Reveal>
            <section className="sa-doc-section" id="windows">
              <H2 no="27">Windows 11 и Windows Server</H2>
              <p>
                Windows-устройства — полноценный виртуальный десктоп: экран блокировки, меню Пуск,
                панель задач с треем, окна приложений. Доступен двумя способами: вкладка «Рабочий стол»
                в окне устройства или <b>RDP-подключение</b> из тулбара (адрес — IP машины; на цели
                должен быть включён RDP и открыт порт 3389 — включается в «Параметрах» самой Windows).
              </p>
              <h3 className="sa-doc-h3">Приложения и что они умеют</h3>
              <ul>
                <li><b>Microsoft Edge</b> — настоящий браузер симуляции: адресная строка понимает IP и hostname любого устройства сети. Наберите <code>https://10.10.10.1:8006</code> — откроется панель Proxmox прямо в Windows, и вы сможете создать ВМ для серверной, не покидая рабочей станции. Несуществующий адрес честно даст DNS_PROBE_FINISHED_NXDOMAIN, выключенное устройство — таймаут.</li>
                <li><b>Параметры</b>: Система (имя ПК, домен, роли, железо), Сеть (адаптер, DHCP-кнопка), RDP (включение и файрвол), Брандмауэр (профили и правила). Кнопки выполняют реальные команды (<code>netsh</code>, <code>reg add</code>) — окно не закрывается, состояние обновляется.</li>
                <li><b>Диспетчер серверов</b> (Server): плитки, установка ролей кнопкой (DNS, DHCP, IIS, AD DS...), быстрые команды к установленным ролям.</li>
                <li><b>Диспетчер задач</b>: вкладка «Службы» — состояние служб; вкладка «Ресурсы» — ЦП/память/диск, зависящие от числа запущенных служб и спецификации железа.</li>
                <li><b>PowerShell</b> — полноценный CLI: Get/New-NetIPAddress, Test-Connection, Install-WindowsFeature, AD (New-ADUser, Install-ADDSForest), DNS/DHCP-командлеты, пайпы <code>| select/where/sort</code>.</li>
                <li><b>Проводник</b>: диск C: с заполнением от объёма диска из спецификации.</li>
              </ul>
              <h3 className="sa-doc-h3">Типовой сценарий: серверная через Windows</h3>
              <ul>
                <li>ПК администратора с Windows 11 → Edge → <code>https://&lt;IP Proxmox&gt;:8006</code> → логин → Create VM (мастер сам подскажет, если памяти не хватает).</li>
                <li>Или через RDP на Windows Server → «Диспетчер серверов» → установка ролей → <code>Install-ADDSForest -DomainName corp.local</code> → второй сервер вводите в домен командой в его PowerShell.</li>
              </ul>
              <Note kind="info" title="Как в жизни">
                Сеть Windows — та же симуляция: DHCP, ARP, TTL, файрвол с правилами (ICMP-эхо
                отбрасывается, если правило выключено). Пинг «не идёт» из Windows — ищите в
                брандмауэре: как в жизни.
              </Note>
            </section>
          </Reveal>

          {/* ============ 28. Городская сеть ============ */}
          <Reveal>
            <section className="sa-doc-section" id="city">
              <H2 no="28">Городская сеть Верхнегорск: большая лаба</H2>
              <p>
                Демо-лаборатория <b>«Сеть целого города»</b> — весь материал документации в одном сценарии:
                ~60 устройств на 16 площадках. Иерархия настоящей операторской сети: два провайдера
                (НЕОН-BB — основной транзит и ОРБИТА-НЕТ — резерв) → дата-центр → узел агрегации →
                магистральные роутеры → офисы и жилые дома. Режим «К» показывает карту города,
                режим «Ф» — физику кабелей, «М» — путь пакета хоп за хопом.
              </p>
              <h3 className="sa-doc-h3">Из чего состоит город</h3>
              <ul>
                <li><b>Дата-центр</b>: бордерные роутеры DC-GW1/GW2 (по одному на провайдера), файрвол DC-FW, два коммутатора, гипервизоры PVE-1 и PVE-2 (городской портал, DNS, видеонаблюдение, backup), NAS и цепь питания: ИБП → два PDU → стойки. Питание уже заведено — розетки можно гейтить из веб-карты ИБП.</li>
                <li><b>Узел агрегации и магистраль</b>: POP-SW (L3, три SVI — два аплинка к ДЦ и городское кольцо), роутеры CITY-NORTH и CITY-SOUTH, к которым подключены улицы. Умный резерв: GW2 ведёт на POP вторым линком — переключение де-факто меняет транзит.</li>
                <li><b>БЦ «Гидрострой»</b>: роутер → L3-коммутатор с VLAN 10 (админка, Windows Server 2022 с IIS) и VLAN 30 (МФУ и NAS), меж-VLAN маршрутизация; Wi-Fi VLAN вынесен на роутер с DHCP-пулом. Windows-машины с готовой ОС, часть ПК — на Debian.</li>
                <li><b>Офис «Медиа-Сервис»</b>: роутер с NAT и DHCP на всю плоскую сеть, камера на входе, принтер, точка доступа.</li>
                <li><b>Три жилых дома</b>: домовые ШКАС → квартирные роутеры с NAT и DHCP. Среди них MikroTik hEX с LAN-мостом ether2-5 (кадры между квартирой ходят на L2), домашние камеры, Raspberry Pi со страницей «умного дома», Android-телефон через USB-C→RJ45 адаптер, пять точек доступа Wi-Fi.</li>
              </ul>
              <h3 className="sa-doc-h3">Что уже работает из коробки</h3>
              <ul>
                <li>Квартиры и офисы <b>в интернете</b>: NAT квартирных роутеров → город → POP → DC-GW1 → НЕОН-BB (у транзитного оператора прописаны обратные маршруты в городские сети). Проверьте traceroute 8.8.8.8 с любого ПК.</li>
                <li>DHCP всюду: в квартирах, офисе «Медиа-Сервис» и Wi-Fi VLAN «Гидростроя» адреса выдаются автоматически — подключите ноутбук к Wi-Fi и сделайте ipconfig /all.</li>
                <li>Городская DNS — контейнер dns-city (10.10.0.22) с зоной verhnegorsk.ru: у всех DHCP-клиентов она прописана DNS-сервером.</li>
              </ul>
              <Note kind="info" title="С чего начать">
                Откройте лабу в списке «Лаборатории» (метка «демо») и идите по пяти миссиям:
                запуск ВМ в ДЦ → квартира до городского портала → интернет через провайдера →
                офисные VLAN и Wi-Fi → умный дом и видеонаблюдение. Автопроверка отмечает шаги зелёным.
              </Note>
              <h3 className="sa-doc-h3">Чему учит эта лаба</h3>
              <ul>
                <li>Проследите полный путь пакета: LT-21 (Wi-Fi квартиры) → NAT → ШКАС → магистраль → POP → бордер → транзит: в режиме «М» видно каждый хоп и каждый NAT-преобразования адресов.</li>
                <li>Попробуйте «урезать» город: выключите розетку PDU с DC-GW1 (ups outlet или веб-карта ИБП) — трафик по основному пути умрёт; переключите маршрут POP на резервный аплинк — сеть жива, но транзит уже ОРБИТА-НЕТ.</li>
                <li>Камера двора (192.168.88.20) видна только внутри своей квартиры: квартирный NAT прячет её от города. Почему — объясняет раздел 8 (NAT).</li>
              </ul>
            </section>
          </Reveal>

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
                  <span className="material-symbols-rounded">arrow_outward</span>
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
        <span className="material-symbols-rounded">arrow_upward</span>
      </button>
    </div>
  );
}
