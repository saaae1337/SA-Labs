import Link from "next/link";
import type { Metadata } from "next";

/* HTML всегда свежий: старый HTML ссылается на хешированные чанки, удалённые новым билдом */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Документация — SA Labs",
  description:
    "Руководство пользователя SA Labs: быстрый старт, CLI-справочник Cisco IOS (включая OSPF и L3-коммутатор) и Linux, службы, DHCP/DNS/NAT/ACL, режимы канваса, журнал и снимки, миссии и экзамены, формат лабораторий, горячие клавиши.",
};

export default function Docs() {
  return (
    <div className="docs-shell">
    <div className="docs">
      <Link href="/" className="back">← на главную</Link>
      <h1>Документация SA Labs</h1>
      <p className="doc-meta">СИМУЛЯТОР СЕТЕЙ · РЕВИЗИЯ 7.0 · ФОРМАТ ЛАБОРАТОРИИ JSON v1.2</p>

      <div className="toc">
        <a href="#start"><span className="toc-no">1</span>Быстрый старт</a>
        <a href="#devices"><span className="toc-no">2</span>Каталог устройств</a>
        <a href="#cli-ios"><span className="toc-no">3</span>CLI Cisco IOS</a>
        <a href="#cli-linux"><span className="toc-no">4</span>CLI Linux (ПК и сервер)</a>
        <a href="#services"><span className="toc-no">5</span>Службы сервера</a>
        <a href="#dhcp"><span className="toc-no">6</span>DHCP: клиент и сервер</a>
        <a href="#dns"><span className="toc-no">7</span>DNS: имена в сети</a>
        <a href="#nat"><span className="toc-no">8</span>NAT и PAT</a>
        <a href="#acl"><span className="toc-no">9</span>ACL: списки доступа</a>
        <a href="#ospf"><span className="toc-no">10</span>OSPF: динамическая маршрутизация</a>
        <a href="#l3switch"><span className="toc-no">11</span>Коммутатор L3 и меж-VLAN</a>
        <a href="#diagnostics"><span className="toc-no">12</span>Диагностика</a>
        <a href="#missions"><span className="toc-no">13</span>Миссии и экзамены</a>
        <a href="#editor"><span className="toc-no">14</span>Редактор и режимы канваса</a>
        <a href="#journal"><span className="toc-no">15</span>Журнал, снимки, экспорт</a>
        <a href="#format"><span className="toc-no">16</span>Формат лаборатории</a>
        <a href="#hotkeys"><span className="toc-no">17</span>Горячие клавиши</a>
        <a href="#cables"><span className="toc-no">18</span>Кабели, разъёмы и порты</a>
        <a href="#power"><span className="toc-no">19</span>Питание стойки: PDU</a>
        <a href="#os"><span className="toc-no">20</span>Операционные системы устройств</a>
        <a href="#pve"><span className="toc-no">21</span>Proxmox VE: гипервизор, ВМ и контейнеры</a>
        <a href="#ui40"><span className="toc-no">22</span>Панель управления и контекстное меню</a>
        <a href="#how"><span className="toc-no">23</span>Как это работает (DES)</a>
      </div>

      <h2 id="start"><span className="no">1</span>Быстрый старт</h2>
      <ol>
        <li>Откройте <Link href="/app">симулятор</Link> — загрузится последняя лаборатория.</li>
        <li>Выберите лабораторию в левой панели (девять демо-лабораторий с миссиями — от домашней сети до spine-leaf дата-центра).</li>
        <li>Дважды кликните по устройству — откроется терминал внизу.</li>
        <li>Настройте сеть через CLI, наблюдайте пакеты во вкладке «Пакеты».</li>
        <li>Нажмите «Проверить миссии» — автогрейдер прогонит ping/DNS/HTTP-проверки в виртуальном времени.</li>
      </ol>
      <div className="note"><b>Совет.</b> <span className="kbd">Ctrl+K</span> — командная палитра: устройства, добавление узлов, лаборатории и диагностика без мыши.</div>

      <h2 id="devices"><span className="no">2</span>Каталог устройств</h2>
      <table>
        <thead><tr><th>Устройство</th><th>CLI</th><th>Ключевые функции</th></tr></thead>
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

      <h2 id="cli-ios"><span className="no">3</span>CLI Cisco IOS</h2>
      <p>
        Поддерживаются режимы <code>user exec → privileged → global config → interface / vlan / dhcp-pool</code>,
        префиксные сокращения (<code>conf t</code>, <code>sh ip int br</code>), автодополнение по <span className="kbd">Tab</span>,
        контекстная справка по <code>?</code>, история по стрелкам, сохранение конфигурации и откат через reload.
      </p>
      <div className="code-block">{`enable                        ! войти в privileged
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
write memory`}</div>
      <h3>show-команды</h3>
      <div className="code-block">{`show ip route              show running-config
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
clear arp                  clear ip dhcp binding *`}</div>

      <h2 id="cli-linux"><span className="no">4</span>CLI Linux (ПК и сервер)</h2>
      <div className="code-block">{`ip addr show                          ip addr add 192.168.1.10/24 dev eth0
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
hostname <имя>`}</div>
      <h3>Система, логи и производительность</h3>
      <div className="code-block">{`iperf3 -s                             ! сервер на порту 5201
iperf3 -c 192.168.1.10 [-t 10]        ! тест скорости по реальному пути
ss                                    ! слушающие сокеты (22/80/53/67/5201)
ps                                    ! процессы (systemd, nginx, sshd…)
journalctl [-u nginx]                 ! журнал службы
hostnamectl                           ! ОС, ядро, платформа
hostnamectl set-hostname web01        ! сменить имя
timedatectl                           ! время, зона, NTP
whoami  ·  ls [-l]  ·  ls /etc`}</div>
      <div className="note"><b>iperf3 считает по-настоящему.</b> Клиент подключается только к узлу, где запущен <code>iperf3 -s</code>, и измеряет узкое место реального пути: медь Cat5 покажет ~94 Мбит/с, гигабит — ~940, Wi-Fi — ~280. Это тот же расчёт, что и у анимации пакетов на канвасе.</div>
      <div className="note"><b>tcpdump.</b> Живой перехват кадров на интерфейсе (или <code>-i any</code>) прямо в терминале: ARP-запросы, DHCP DORA, DNS-запросы, TCP-рукопожатия — с таймстампами и длиной кадра. Остановка — Ctrl+C.</div>
      <div className="note"><b>SSH.</b> Сессия открывается, если до цели есть L3-маршрут и служба sshd запущена. Внутри сессии вы работаете в CLI удалённого устройства; <code>exit</code> возвращает на исходный узел.</div>

      <h2 id="services"><span className="no">5</span>Службы сервера</h2>
      <p>Сервер управляется через systemd-подобный интерфейс. Остановка службы сразу меняет поведение сети: DNS перестаёт отвечать, nginx отвергает TCP-соединения (RST), dhcpd молчит.</p>
      <div className="code-block">{`systemctl list-units
systemctl status nginx
systemctl stop nginx                  systemctl start named
nginx page <текст/HTML>               ! содержимое index.html
named record add web.lab 192.168.10.50
named record del web.lab              named record list
dhcpd range 192.168.10.100 192.168.10.149
dhcpd gateway 192.168.10.1            dhcpd dns 192.168.10.50
dhcpd prefix 24                       dhcpd interface eth0
dhcpd leases`}</div>

      <h2 id="dhcp"><span className="no">6</span>DHCP: клиент и сервер</h2>
      <p>
        Реализована полная последовательность DORA: Discover → Offer → Request → Ack — каждый кадр виден в инспекторе.
        Клиент умеет <code>dhclient eth0</code> (и <code>dhclient -r</code> для освобождения), сервер отвечает из пула,
        выдаёт адрес, маску, шлюз и DNS, ведёт таблицу аренд, продлевает их на середине срока и отзывает по истечении.
      </p>
      <ul>
        <li><b>Сервер-роутер (IOS):</b> <code>ip dhcp pool LAN</code> → network / default-router / dns-server / range / lease; <code>show ip dhcp binding</code>.</li>
        <li><b>Сервер-Linux:</b> <code>dhcpd range/gateway/dns/prefix/interface</code> + <code>dhcpd leases</code>.</li>
        <li><b>Клиент-роутер (WAN):</b> <code>interface gi0/1 → ip address dhcp</code>.</li>
      </ul>

      <h2 id="dns"><span className="no">7</span>DNS: имена в сети</h2>
      <ul>
        <li>Клиент хранит <code>/etc/resolv.conf</code> (<code>resolv add 8.8.8.8</code>) и кеш; сервер DHCP может прилетать с DNS автоматически.</li>
        <li><code>dig</code>/<code>nslookup</code> шлют UDP-запрос на порт 53; ответ содержит A-запись или NXDOMAIN.</li>
        <li><code>ping web.lab</code> и <code>curl http://web.lab</code> разрешают имя через DNS перед отправкой.</li>
        <li>Записи зоны: <code>named record add web.lab 192.168.10.50</code> на сервере.</li>
      </ul>

      <h2 id="nat"><span className="no">8</span>NAT и PAT</h2>
      <ol>
        <li>Разметьте роли интерфейсов: <code>ip nat inside</code> / <code>ip nat outside</code>.</li>
        <li><b>PAT (overload):</b> <code>access-list 1 permit 192.168.1.0 0.0.0.255</code> → <code>ip nat inside source list 1 interface gi0/1 overload</code>. Каждый поток получает запись в таблице трансляций с таймером.</li>
        <li><b>Статический NAT:</b> <code>ip nat inside source static 192.168.1.10 203.0.113.20</code> — адрес публикуется, роутер отвечает proxy-ARP за него во внешней сети.</li>
        <li>Наблюдение: <code>show ip nat translations</code>, <code>show ip nat statistics</code>, таблица NAT во вкладке «Таблицы».</li>
      </ol>
      <div className="note"><b>Реализм.</b> Провайдер не маршрутизирует частные сети: без трансляции обратный трафик не вернётся — это видно в инспекторе как «нет маршрута» на внешнем роутере.</div>

      <h2 id="acl"><span className="no">9</span>ACL: списки доступа</h2>
      <div className="code-block">{`! standard (1-99): только источник
access-list 1 permit 192.168.1.0 0.0.0.255
! extended (100-199): протокол, источник, назначение, порт
access-list 100 deny ip any host 192.168.7.50
access-list 100 permit tcp any host 192.168.7.50 eq 80
access-list 100 permit ip any any
! применение
interface gi0/1
  ip access-group 100 in        ! или out`}</div>
      <p>
        Правила проверяются по порядку, в конце каждого списка — неявный <code>deny any</code>.
        Отброшенные пакеты видны в инспекторе (фильтр «Только отброшенные») с указанием номера ACL и интерфейса.
        ACL также используется как фильтр для PAT-правила.
      </p>

      <h2 id="ospf"><span className="no">10</span>OSPF: динамическая маршрутизация</h2>
      <p>
        OSPFv2 реализован поверх DES: hello-протокол (5/20 с в сжатом тайминге симуляции), смежность по модели
        point-to-point, Router-LSA с лавинной рассылкой и SPF-Дейкстра. Маршруты устанавливаются с административной
        дистанцией 110 и отображаются в <code>show ip route</code> кодом <code>O</code> (<code>O 172.16.22.0/24 [110/12] via …</code>).
        Вся сходимость детерминирована: таймеры и порядок обработки идут через очередь событий движка.
      </p>
      <div className="code-block">{`router ospf 1                          ! запуск процесса (config-router)
router-id 3.3.3.3                      ! идентификатор (по умолчанию — старший IP)
network 10.0.23.0 0.0.0.3 area 0       ! wildcard-маска, как в реальном IOS
network 192.168.30.0 0.0.0.255 area 0
passive-interface gi0/1                ! анонс без hello (для LAN-интерфейсов)
no router ospf 1                       ! снять процесс целиком`}</div>
      <h3>show-команды OSPF</h3>
      <div className="code-block">{`show ip ospf                  ! сводка процесса: Router ID, соседи, LSA
show ip ospf neighbor         ! таблица соседей и состояний (FULL / INIT / 2WAY)
show ip ospf interface brief  ! OSPF на интерфейсах: area, cost, nbrs
show ip ospf database         ! LSDB: Router-LSA каждого узла и его связи
show ip protocols             ! активные протоколы маршрутизации`}</div>
      <div className="note"><b>Смотрите вживую.</b> <code>%OSPF-5-ADJCHG</code> появляется в логе при установке/разрыве смежности; соседа можно «уронить» выдернув кабель — маршруты пересчитаются через SPF. Таблица соседей дублируется во вкладке «Таблицы» (раздел OSPF).</div>

      <h2 id="l3switch"><span className="no">11</span>Коммутатор L3 и меж-VLAN маршрутизация</h2>
      <p>
        <b>Коммутатор L3</b> — это коммутатор L2 плюс SVI-интерфейсы. Классическая схема «интер-VLAN на одной коробке»:
        порты разводятся по VLAN, создаётся <code>interface vlan N</code> с адресом-шлюзом, включается <code>ip routing</code>.
        SVI поднимается только тогда, когда в VLAN есть активный (forwarding) порт. OSPF можно запускать на SVI —
        процесс общий с роутерами.
      </p>
      <div className="code-block">{`vlan 10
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
show ip route                         ! C 192.168.10.0/24 … Vlan10`}</div>

      <h2 id="diagnostics"><span className="no">12</span>Диагностика</h2>
      <ul>
        <li><b>ping</b> — по IP и по имени; <code>-c N</code> на Linux; Ctrl+C прерывает.</li>
        <li><b>traceroute</b> — на Linux и в IOS; видны промежуточные хопы по TTL и время отклика.</li>
        <li><b>Инспектор пакетов</b> — разбор всех заголовков, причины дропов: link down, interface down, VLAN mismatch, STP-состояние, TTL exceeded, no route, ACL deny, NAT no translation.</li>
        <li><b>Таблицы</b> — интерфейсы (с ролями NAT и ACL), ARP, MAC, маршруты (включая код O для OSPF), VLAN, DHCP-аренды, NAT-трансляции, списки ACL, OSPF-соседи, службы.</li>
        <li><b>Генератор неисправностей</b> — кнопка «Сломать сеть»: шлюз, интерфейс, VLAN, маршрут, служба, ACL или network-стейтмент OSPF. Найдите и устраните.</li>
        <li><b>Трассировка «от и до»</b> — в инспекторе пакетов кнопка «Проследить путь»: канвас в режиме «М» показывает цепочку узлов с номерами, бегущий пакет и аннотации обработки на каждом хопе (ARP-кэш, выбор маршрута, ACL, NAT, VLAN/STP, доставка).</li>
        <li><b>Браузер оператора</b> — плавающее окно с адресной строкой: веб-интерфейсы устройств доступны только если у них есть IP, питание, ОС и слушающий сервис (PVE на :8006 с предупреждением о самоподписанном сертификате; nginx на :80; страницы управления роутеров и принтера). Иначе — честные ошибки: timeout, connection refused.</li>
      </ul>

      <h2 id="missions"><span className="no">13</span>Миссии и экзамены</h2>
      <p>
        Миссии проверяют <b>конечное состояние сети</b>, а не последовательность команд: ping-проверки (в т.ч. отрицательные — «гость не должен пинговать сервер»), DHCP-аренды, DNS-разрешение, HTTP 200, состояние служб, наличие ACL/маршрута, NAT-трансляции.
      </p>
      <div className="note ok"><b>Экзамен.</b> Кнопка «Начать экзамен» включает таймер лаборатории и прячет подсказки и эталонные решения. По истечении времени выполняется автопроверка с отчётом.</div>

      <h2 id="editor"><span className="no">14</span>Редактор и режимы канваса</h2>
      <ul>
        <li>Добавление устройств из палитры (ПК, сервер, L2, L3, роутер), перетаскивание по канвасу.</li>
        <li>Кабель: кнопка «Проложить кабель» или палитра → клик по двум устройствам; свободные порты выбираются автоматически, занятые — валидируются.</li>
        <li>Зум колесом, панорама фоном, «вписать в экран».</li>
        <li>Клик по кабелю выделяет его; <span className="kbd">Delete</span> удаляет выделенное.</li>
        <li>Петли L2 обнаруживаются автоматически — STP блокирует избыточный порт.</li>
      </ul>
      <p>Шесть режимов топологии — кнопки в HUD над канвасом или клавиши <span className="kbd">1</span>–<span className="kbd">6</span>:</p>
      <table>
        <thead><tr><th>Режим</th><th>Что показывает</th></tr></thead>
        <tbody>
          <tr><td><b>Логика (1)</b></td><td>устройства, соединения, длина кабелей, анимация пакетов</td></tr>
          <tr><td><b>Физика (2)</b></td><td>физический мир как в Packet Tracer: локации (провайдер → ЦОД → узлы → города → дома → квартиры), карточки зданий, чертёж стойки 42U с юнитами и LED портов, передние панели устройств с разъёмами и дальним концом кабеля, лоток неразмещённого оборудования</td></tr>
          <tr><td><b>Карта (3)</b></td><td>площадки-зоны с магистралями между ними, провис и натяжение кабелей внутри зон</td></tr>
          <tr><td><b>Рентген (4)</b></td><td>на каждом линке — VLAN/IP его концов (access V10, trunk 10,20, IP-адреса), на устройстве — адрес и бейджи ospf/ip routing</td></tr>
          <tr><td><b>Маршруты (5)</b></td><td>выберите устройство и введите IP — путь L3 подсветится по хопам (данные из реальных таблиц маршрутизации, не из декора)</td></tr>
          <tr><td><b>Трафик (6)</b></td><td>толщина и цвет линков по интенсивности кадров за последние 3 виртуальные секунды</td></tr>
        </tbody>
      </table>

      <h2 id="journal"><span className="no">15</span>Журнал, снимки, экспорт</h2>
      <ul>
        <li><b>Журнал</b> (вкладка справа) — лента всех команд с фильтром: видно, кто и что настраивал.</li>
        <li><b>Снимки состояния</b> — полная копия лаборатории (автоматически каждые 12 команд или вручную). Два снимка можно сравнить диффом конфигураций по узлам — как git diff.</li>
        <li><b>Откат</b> — снимок замещает текущее состояние лаборатории: безопасный «Ctrl+Z» для всей сессии.</li>
        <li><b>Экспорт JSON</b> — текущая лаборатория в открытый формат (импорт из файла тоже доступен).</li>
        <li><b>Экспорт конфигов</b> — running-config всех устройств одним текстовым файлом (перенос на реальное оборудование).</li>
        <li><b>Настройки</b> — размер шрифта терминала, решётка канваса, анимация пакетов; сохраняются в браузере.</li>
      </ul>

      <h2 id="format"><span className="no">16</span>Формат лаборатории (JSON v1.2)</h2>
      <div className="code-block">{`{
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
}`}</div>
      <p>Типы проверок миссий: <code>ping</code> (с <code>expect: "fail"</code>), <code>iface-up</code>, <code>ip-in-subnet</code>, <code>route-exists</code>, <code>vlan-access</code>, <code>vlan-trunk-allows</code>, <code>ospf-neighbor-count</code>, <code>ip-routing-enabled</code>, <code>dhcp-lease</code>, <code>dns-resolves</code>, <code>http-ok</code>, <code>service-state</code>, <code>acl-present</code>, <code>nat-translation</code>.</p>

      <h2 id="hotkeys"><span className="no">17</span>Горячие клавиши</h2>
      <table>
        <thead><tr><th>Клавиши</th><th>Действие</th></tr></thead>
        <tbody>
          <tr><td><span className="kbd">Ctrl+K</span></td><td>командная палитра</td></tr>
          <tr><td><span className="kbd">Ctrl+S</span></td><td>сохранить лабораторию</td></tr>
          <tr><td><span className="kbd">Пробел</span></td><td>пауза / пуск симуляции</td></tr>
          <tr><td><span className="kbd">Delete</span></td><td>удалить выбранное устройство/кабель</td></tr>
          <tr><td><span className="kbd">Esc</span></td><td>отмена режима кабеля / закрыть палитру</td></tr>
          <tr><td><span className="kbd">Tab</span>, <code>?</code></td><td>автодополнение и справка в терминале</td></tr>
          <tr><td><span className="kbd">↑ ↓</span></td><td>история команд</td></tr>
          <tr><td><span className="kbd">Ctrl+C</span></td><td>прервать ping в терминале</td></tr>
          <tr><td><span className="kbd">T</span></td><td>терминал выбранного устройства</td></tr>
          <tr><td><span className="kbd">F</span></td><td>вписать всю топологию в экран</td></tr>
        </tbody>
      </table>

      <h2 id="cables"><span className="no">18</span>Кабели, разъёмы и порты</h2>
      <p>
        У каждого устройства — физические порты с конкретным разъёмом. Кабель подходит только в совместимый разъём:
        RJ45 в RJ45, SFP+ в SFP+, QSFP+ только в QSFP+, консольный — из USB-A/USB-C в console-порт Cisco. Кабель с другим
        разъёмом «не воткнётся»: в окне выбора порта несовместимые разъёмы подсвечены серым с перечёркиванием, а движок
        всё равно отклонит соединение с объяснением. Шнур питания и консольный можно втыкать любым концом. Длина сегмента
        считается по расстоянию на канвасе (≈1 м на 12 px) и проверяется по пределу среды передачи. На пластине устройства —
        LED-полоска портов: зелёный — link up, янтарный — кабель воткнут без линка, серый — свободен.
      </p>
      <table>
        <thead><tr><th>Кабель</th><th>Разъёмы</th><th>Скорость</th><th>Максимум</th><th>Назначение</th></tr></thead>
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
      <div className="note"><b>Согласование.</b> Скорость линка = минимум из возможностей двух портов и кабеля (Cat5 в 1G-портах даст 100 Мбит/с; DAC-40G в SFP+ не встанет). Проверить линк: <code>show interfaces status</code> на коммутаторе, <code>ethtool eth0</code> и <code>lspci</code> на Linux, <code>show cdp neighbors</code> — кто подключён к соседним портам.</div>

      <h2 id="power"><span className="no">19</span>Питание стойки: PDU</h2>
      <p>
        У сетевых устройств есть вход БП IEC C14 (<code>PS1</code>), у PDU — 8 розеток C13 и вход C14. Соедините шнуром
        питания розетку PDU с входом БП устройства — и розетка начнёт управлять питанием: выключение PDU обесточивает все
        подключённые устройства (порты падают, службы останавливаются), повторное включение PDU устройства сами не
        поднимает — включайте вручную, wake-on-AC не эмулируется. Ноутбук и телефон работают от батареи и PDU им не нужны.
        Состояние розеток: <code>show outlets</code> в терминале PDU.
      </p>

      <h2 id="os"><span className="no">20</span>Операционные системы устройств</h2>
      <p>
        Новые ПК, ноутбуки, телефоны и серверы появляются «голой железякой»: терминал показывает экран UEFI без
        загрузочного устройства. Установите ОС: двойной клик по устройству → вкладка «Система» → выберите дистрибутив
        (или правый клик → «Установка ОС»). Установка занимает несколько виртуальных секунд и идёт в терминале.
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
        Питание — реалистичное: <code>poweroff</code> в CLI или кнопка в панели гасит устройство (порты падают, служба
        останавливаются). Включение поднимает конфигурацию из сохранённой — как настоящая загрузка. У устройств IOS
        «перезагрузка» = загрузка из startup-config.
      </p>

      <h2 id="pve"><span className="no">21</span>Proxmox VE: гипервизор, ВМ и контейнеры</h2>
      <p>
        Установите на сервер Proxmox VE (или возьмите готовый узел из палитры «Сервер с Proxmox VE»). Узел получает
        физические порты eno1/eno2 (1G RJ45) и eno3 (10G SFP+), VLAN-aware бридж <code>vmbr0</code> и mgmt-адрес
        (задаётся в JSON или через конфиг). Внутри создаются полноценные гости — они появляются в сети как обычные узлы:
        у них свой терминал, службы, ARP и MAC-таблица.
      </p>
      <h3>CLI гипервизора</h3>
      <div className="cmd">{`pveversion                    # версия PVE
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
systemctl list-units          # pveproxy (Web UI 8006), pvedaemon…`}</div>
      <div className="note"><b>Сеть гостей.</b> ВМ/CT подключается к <code>vmbr0</code> (tap-порт, access в VLAN тега; тег &gt; 1 — тегированный трафик 802.1Q). Физический eno1 — транк. Трафик гостя виден в инспекторе пакетов: eth0 → tap → vmbr0 → eno1 → кабель. Бридж участвует в STP наравне с коммутаторами.</div>
      <p>
        Панель управления узлом (двойной клик → вкладка «Proxmox») дублирует CLI: сводка хранилищ, список гостей с
        кнопками Запуск/Стоп/Консоль/Снимок/Бэкап/Удалить, чипы снимков с быстрым откатом, таблица резервных копий
        и мастер создания ВМ и контейнеров (vCPU, RAM, диск, VLAN-тег, службы).
        Лаборатория «Офис на Proxmox» показывает всё это в сборке: PVE-1, ВМ с nginx, контейнер, офисный ПК.
      </p>

      <h2 id="ui40"><span className="no">22</span>Панель управления и контекстное меню</h2>
      <ul>
        <li><b>Двойной клик по устройству</b> — плавающая панель управления: перетаскивается за шапку и растягивается за угол под ваши нужды. Вкладки: Обзор (аппаратура, действия), Порты (разъёмы, кабели, пиры), Таблицы (ARP/MAC/маршруты/VLAN), Службы (кнопки systemctl), Система (ОС и питание), Proxmox.</li>
        <li><b>Правый клик по устройству</b> — меню: терминал, панель, «кабель отсюда», установка ОС, управление гостями Proxmox, питание, переименование, удаление.</li>
        <li><b>Правый клик по канвасу</b> — добавить устройство (ПК/ноутбук/телефон/сервер/PVE/коммутаторы/роутер/файрвол/PDU), проложить кабель, экспорт.</li>
        <li><b>Прокладка кабеля</b> — выберите тип кабеля в баннере (каталог с характеристиками), кликните устройство, выберите конкретный порт из списка (занятые порты помечены), затем второй порт. Несовместимый разъём или превышенная длина отклоняются с причиной.</li>
        <li><b>Пространство</b> — панель устройств сворачивается в рельсу (кнопка «Устройства» в шапке), правая панель скрывается, высота терминалов тянется мышью и сворачивается двойным кликом по разделителю.</li>
      </ul>

      <h2 id="how"><span className="no">23</span>Как это работает (DES)</h2>
      <p>
        Ядро — дискретно-событийная симуляция: события («пакет прибыл на порт», «истёк таймер STP», «истекла аренда DHCP»)
        лежат в min-heap по виртуальному времени; между событиями время «прыгает». Каждое устройство — конечный автомат
        с таблицами состояния (MAC, ARP, маршруты, NAT, аренды, STP). Случайность (задержки обработки, выбор порта) —
        из детерминированного PRNG с сидом лаборатории: один seed и одни действия дают один результат.
      </p>
      <ul>
        <li>Пакет: формирование → propagation (длина кабеля) → сериализация → обработка получателем.</li>
        <li>Транзит через роутер: TTL → ACL in → маршрут → NAT → ACL out → ARP → отправка.</li>
        <li>STP: пересчёт Дейкстрой от корневого моста, порты проходят listening → learning → forwarding.</li>
        <li>OSPF: hello → смежность → Router-LSA лавиной → LSDB → SPF-Дейкстра → маршруты [110/cost] в таблицу.</li>
        <li>DES живёт в Web Worker и не блокирует интерфейс; обмен — сообщениями.</li>
      </ul>

      <h2 id="webui"><span className="no">24</span>Веб-интерфейсы устройств</h2>
      <p>
        У многих устройств есть собственный веб-интерфейс — как в жизни: правый клик → «Веб-интерфейс (браузер)»
        открывает плавающий браузер оператора. Страница появится только если у устройства есть IP, питание и
        слушающий HTTP-порт — иначе честная ошибка браузера (timeout / refused / unresolved).
      </p>
      <table>
        <thead><tr><th>Устройство / ОС</th><th>Адрес</th><th>Что внутри</th></tr></thead>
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
      <div className="note"><b>curl-знакомство.</b> Все эти страницы отвечают и через <code>curl</code> из терминала: HTTP-транзакция (TCP-рукопожатие, GET, ответ) полностью симулируется и видна в tcpdump.</div>
    </div>
    </div>
  );
}
