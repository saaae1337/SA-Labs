"use client";

/* Документация SA Labs — контент разделов 01–13.
   Каждый компонент — содержимое одного раздела; каркас (сворачивание,
   нумерация, оглавление) собирает DocsPage. */

import Link from "next/link";
import { Code, Fold, K, Note, T } from "./ui";

/* ============ 01 БЫСТРЫЙ СТАРТ ============ */
export function SecStart() {
  return (
    <>
      <p>
        Симулятор — это один стенд в браузере: слева палитра устройств и лаборатории, в центре канвас
        топологии, справа инспектор пакетов и таблицы, внизу — терминалы. Ничего скачивать не нужно:
        откройте <Link href="/app">/app</Link> и соберите первую сеть за пять минут.
      </p>
      <ol>
        <li>
          Откройте <Link href="/app">симулятор</Link> — загрузится последняя лаборатория.
        </li>
        <li>Выберите лабораторию в левой панели: 13 демо-лабораторий с миссиями — от домашней сети до spine-leaf дата-центра.</li>
        <li>Дважды кликните по устройству — откроется терминал внизу экрана.</li>
        <li>Настройте сеть через CLI и наблюдайте пакеты во вкладке «Пакеты».</li>
        <li>Нажмите «Проверить миссии» — автогрейдер прогонит ping/DNS/HTTP-проверки в виртуальном времени.</li>
      </ol>
      <Fold title="Первые десять минут: маршрут новичка">
        <ol>
          <li>Возьмите лабораторию «Домашняя сеть: первый ping» — в ней уже есть роутер, коммутатор, ПК и облако провайдера.</li>
          <li>Двойной клик по ПК → терминал. Команда <code>ip addr show</code> покажет интерфейс без адреса.</li>
          <li>Включите DHCP-сервер на роутере (команды из лаборатории) и выполните на ПК <code>dhclient eth0</code>.</li>
          <li>Откройте вкладку «Пакеты» — там вся переписка DORA, ARP и ICMP с разбором заголовков.</li>
          <li>Сдайте миссию кнопкой «Проверить миссии» и посмотрите отчёт автогрейдера.</li>
        </ol>
        <p>
          Дальше удобнее идти по разделам: каталог устройств (02), CLI (03–05), службы (06–08) и
          сквозной сценарий «офисная сеть с нуля» (25).
        </p>
      </Fold>
      <Fold title="Интерфейс: что где лежит">
        <T
          head={["Зона экрана", "Что в ней"]}
          rows={[
            ["Шапка канваса", "режимы топологии 1–6, кнопка «Проложить кабель», «Сломать сеть», пауза симуляции, масштаб"],
            ["Левая панель", "список лабораторий, палитра устройств для добавления, дерево площадок в режиме «Физика»"],
            ["Правая панель", "вкладки «Пакеты» (инспектор), «Таблицы» (ARP/MAC/маршруты/VLAN/NAT/ACL/OSPF), «Журнал» (команды и лог), «Снимки»"],
            ["Нижняя часть", "терминалы устройств: по вкладке на каждый открытый CLI; высота тянется мышью, сворачивается двойным кликом по разделителю"],
            ["Окно устройства", "двойной клик по узлу — плавающая панель: Обзор, Порты, Таблицы, Службы, Система, Железо, Proxmox, Рабочий стол"],
          ]}
        />
      </Fold>
      <Note title="Совет.">
        <K>Ctrl+K</K> — командная палитра: устройства, добавление узлов, лаборатории и диагностика без мыши.
        Начните печатать «ping» — палитра найдёт и команду диагностики, и целевое устройство.
      </Note>
      <Note kind="info" title="Первый линк.">
        Кнопка «Проложить кабель» → выберите тип кабеля → кликните первое устройство и порт, затем второе.
        Свободные порты подсвечиваются, занятые и несовместимые недоступны. Подробно о кабелях — раздел 18.
      </Note>
      <Note kind="warn" title="Если «ничего не работает».">
        Проверьте три вещи в порядке очерёдности: питание устройства (вкладка «Система»), состояние линка
        (цвет кабеля на канвасе) и IP-адресацию (<code>show ip interface brief</code> / <code>ip addr show</code>).
        Полный чеклист диагностики — раздел 31 (FAQ).
      </Note>
    </>
  );
}

/* ============ 02 КАТАЛОГ УСТРОЙСТВ ============ */
export function SecDevices() {
  return (
    <>
      <p>
        Каталог — это то, что можно добавить на канвас через палитру или правый клик по пустому месту.
        У каждого устройства своя прошивка/ОС, свой набор портов с разъёмами и свои возможности. Новые
        ПК, ноутбуки, телефоны и серверы приходят «голыми» — без ОС (раздел 20); сетевое оборудование
        (Cisco, MikroTik, PDU) готово к работе сразу.
      </p>
      <T
        head={["Устройство", "CLI", "Ключевые функции"]}
        rows={[
          ["ПК (Linux)", "iproute2-стиль", "ip, ping, dhclient, dig, curl, traceroute, ssh, resolv, cat"],
          ["Сервер (Linux)", "iproute2 + systemctl", "всё как у ПК + службы: sshd, nginx, bind9 (named), dhcpd"],
          ["Raspberry Pi 5 (Linux)", "iproute2 + systemctl", "ставьте Raspberry Pi OS / Ubuntu ARM64 — полноценный мини-сервер: службы, SSH, nginx, аналог Pi-hole через bind9"],
          ["Ноутбук", "iproute2 / nmcli", "как ПК + Wi-Fi-клиент: подключение к точке доступа через «Подключиться к Wi-Fi» или nmcli"],
          ["Телефон (Android)", "ping, ip, curl", "оболочка Android 15; проводная сеть через USB-C→RJ45 адаптер"],
          ["IP-камера (ONVIF)", "busybox прошивки", "из коробки: HTTP 80 (веб-морда с живым кадром), RTSP 554, ONVIF 8899, ip/dhclient, motion, sdcard"],
          ["Коммутатор L2 (Cisco IOS)", "IOS", "VLAN 802.1Q, access/trunk, STP, MAC-таблица, portfast"],
          ["Коммутатор L3 (Cisco IOS)", "IOS", "всё из L2 + SVI (interface vlan N), ip routing, маршрутизация между VLAN, OSPF на SVI, 2×40G QSFP+"],
          ["Роутер (Cisco IOS)", "IOS", "интерфейсы, статика, OSPFv2, DHCP-пулы, NAT/PAT, ACL, traceroute"],
          ["Файрвол (Cisco IOS)", "IOS", "зоны WAN / LAN / DMZ на интерфейсах, политики через ACL, NAT"],
          ["MikroTik hEX", "RouterOS 7", "дерево меню /ip /interface /system, NAT-masquerade, DHCP-клиент, /export, WebFig на :80 — раздел 28"],
          ["Proxmox VE (гипервизор)", "pve (qm / pct / pvesm)", "ВМ и LXC-контейнеры как узлы сети, бридж vmbr0, снимки, vzdump — раздел 21"],
          ["Точка доступа Wi-Fi", "IOS + ap-команды", "SSID, WPA2-PSK, канал, до 6 клиентов (nmcli на ПК/ноутбуке/телефоне), air-линки пунктиром — раздел 29"],
          ["Сетевой принтер", "JetDirect (ограниченный)", "прошивка всегда готова, HTTP 80 / LPD 515 / RAW 9100, ping, arp"],
          ["Облако провайдера (ISP)", "IOS", "DHCP-пул абонентам, DNS 8.8.8.8/8.8.4.4, HTTP-хосты example.net/example.com — внешний мир"],
          ["PDU стойки", "pdu (show outlets)", "8 розеток C13 + вход C14: гейтинг питания устройств шнуром IEC C13→C14 — раздел 19"],
          ["ИБП (UPS)", "ups (show ups)", "розетки C13 с расчётом нагрузки и автономности; командует питанием подключённых устройств"],
          ["NAS-хранилище", "Linux (DSM/OMV)", "DSM 7.2: веб-морда :5000, SMB/NFS, RAID 5 · или установите OpenMediaVault 7 — свой интерфейс на :80"],
          ["Windows-ПК / Windows Server", "cmd.exe / PowerShell", "десктоп с Edge, Параметрами, RDP; роли сервера через Диспетчер серверов — раздел 27"],
        ]}
      />
      <Fold title="Как читать каталог: CLI, порты и ОС">
        <ul>
          <li><b>CLI</b> — какая командная оболочка откроется по двойному клику. У Cisco-устройств это IOS с режимами, у Linux-хостов — iproute2, у MikroTik — RouterOS с деревом меню.</li>
          <li><b>Порты</b> — физические: у хостов обычно один RJ45 eth0 (у ноутбука плюс Wi-Fi), у коммутаторов — блок RJ45 + аплинки SFP+, у L3 — дополнительно QSFP+. Полный разъёмный каталог — раздел 18.</li>
          <li><b>ОС</b> — у сетевого оборудования прошивка уже стоит; у хостов ставится вручную (раздел 20). ОС определяет набор команд и служб.</li>
        </ul>
      </Fold>
      <Fold title="Что умеет каждый класс устройств — сравнение">
        <T
          head={["Возможность", "ПК/сервер Linux", "Cisco IOS", "Windows", "Прошивки (камера/принтер)"]}
          rows={[
            ["Интерфейсы/IP", "ip addr, dhclient", "interface + ip address, ip address dhcp", "ipconfig, Параметры → Сеть", "ip, dhclient"],
            ["Службы", "systemctl (nginx, bind9, dhcpd, sshd)", "пулы DHCP, NAT, ACL внутри IOS", "роли сервера, IIS, AD DS", "HTTP/RTSP/ONVIF, LPD/RAW"],
            ["Диагностика", "ping, traceroute, dig, tcpdump, iperf3", "ping, traceroute, show *", "ping, tracert, nslookup", "ping, arp"],
            ["Веб-интерфейс", "nginx-страница", "страницы управления", "Edge из виртуального десктопа", "веб-морда устройства"],
            ["Питание", "poweroff, PDU/ИБП", "poweroff, reload, PDU/ИБП", "завершение работы, батарея у ноутбука", "PDU/ИБП"],
          ]}
        />
      </Fold>
    </>
  );
}

/* ============ 03 CLI CISCO IOS ============ */
export function SecCliIos() {
  return (
    <>
      <p>
        Поддерживаются режимы <code>user exec → privileged → global config → interface / vlan / dhcp-pool</code>,
        префиксные сокращения (<code>conf t</code>, <code>sh ip int br</code>), автодополнение по <K>Tab</K>,
        контекстная справка по <code>?</code>, история по стрелкам, сохранение конфигурации и откат через reload.
        Команда напечатана — значит, выполнена: никакие настройки не применяются «сами».
      </p>
      <Fold title="Режимы и сокращения: как устроен IOS">
        <T
          head={["Приглашение", "Режим", "Что можно"]}
          rows={[
            ["Router>", "user exec", "смотреть: show, ping, traceroute"],
            ["Router#", "privileged", "+ конфигурация, отладка, сохранение (wr), перезагрузка (reload)"],
            ["Router(config)#", "global config", "hostname, ip route, access-list, ip nat, router ospf, vlan-база"],
            ["Router(config-if)#", "interface", "ip address, no shutdown, switchport, ip nat inside/outside, ip access-group"],
            ["Router(config-vlan)#", "vlan", "name VLAN"],
            ["Router(config-dhcp)#", "dhcp-pool", "network, default-router, dns-server, range, lease"],
          ]}
        />
        <p>
          Сокращения — префиксные: <code>conf t</code> = <code>configure terminal</code>,{" "}
          <code>sh ip int br</code> = <code>show ip interface brief</code>. Если префикс неоднозначен,
          IOS сообщит <code>% Ambiguous command</code> — добавьте букв. <K>Tab</K> допечатывает,
          <code>?</code> после пробела показывает список допустимых продолжений.
        </p>
      </Fold>
      <Fold title="Базовая настройка: имя, интерфейсы, статический маршрут" open>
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
        <p>
          Порядок типовой сборки: имя → интерфейсы и адреса → маршруты (или OSPF из раздела 10) →
          DHCP-пулы → NAT → ACL. В конце — <code>write memory</code>: конфиг сохраняется в
          startup-config, и после <code>reload</code> устройство поднимется с ним.
        </p>
      </Fold>
      <Fold title="Интерфейсы: что важно знать">
        <ul>
          <li><code>show interfaces gi0/0</code> — состояние линка, скорость, счётчики кадров, IP и маска.</li>
          <li><code>show ip interface brief</code> — сводка «интерфейс / адрес / status / protocol» по всем портам; главный инструмент поиска «где сломалось».</li>
          <li><code>no shutdown</code> обязателен: порты роутера по умолчанию выключены (у коммутаторов — включены).</li>
          <li>Сабинтерфейсы для router-on-a-stick: <code>interface gi0/1.10</code> → <code>encapsulation dot1Q 10</code> → <code>ip address …</code> (см. раздел 25, шаг 3).</li>
          <li><code>ip address dhcp</code> превращает интерфейс в DHCP-клиента — увидите полный DORA в «Пакетах».</li>
        </ul>
      </Fold>
      <Fold title="show-команды: полный справочник">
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
        <p>
          Те же таблицы дублируются во вкладке «Таблицы» правой панели: удобно, когда нужно сравнить
          состояние двух устройств бок о бок, не переключая терминалы.
        </p>
      </Fold>
      <Fold title="Обслуживание: сохранение, откат, перезагрузка">
        <ul>
          <li><code>write memory</code> (или <code>copy running-config startup-config</code>) — сохранить текущую конфигурацию.</li>
          <li><code>reload</code> — перезагрузка: running-config сбрасывается к startup-config. Это и есть «откат»: испортили конфигурацию — не сохраняйте и перезагрузите.</li>
          <li><code>show startup-config</code> — что будет после перезагрузки.</li>
          <li>Питание: у IOS-устройств <code>poweroff</code> выключает устройство полностью; включение поднимает его из startup-config.</li>
        </ul>
        <Note kind="tip" title="Правило большого стенда.">
          После каждого рабочего этапа — <code>wr</code>. Снимок состояния в «Журнале» (раздел 15) —
          вторая страховка: он фиксирует всю лабораторию целиком.
        </Note>
      </Fold>
    </>
  );
}

/* ============ 04 CLI LINUX ============ */
export function SecCliLinux() {
  return (
    <>
      <p>
        ПК и серверы с Linux дают классический iproute2-набор. Команды работают как в жизни:
        <code>ping</code> идёт до подтверждения ARP и маршрута, <code>dig</code> шлёт настоящий UDP-запрос,
        <code>curl</code> проходит TCP-рукопожатие. Часть команд доступна и в Windows-подобном виде —
        см. раздел 27.
      </p>
      <Fold title="Сеть: iproute2" open>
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
      </Fold>
      <Fold title="Система, логи и производительность">
        <Code title="systemd и диагностика">{`iperf3 -s                             ! сервер на порту 5201
iperf3 -c 192.168.1.10 [-t 10]        ! тест скорости по реальному пути
ss                                    ! слушающие сокеты (22/80/53/67/5201)
ps                                    ! процессы (systemd, nginx, sshd…)
journalctl [-u nginx]                 ! журнал службы
hostnamectl                           ! ОС, ядро, платформа
hostnamectl set-hostname web01        ! сменить имя
timedatectl                           ! время, зона, NTP
whoami  ·  ls [-l]  ·  ls /etc`}</Code>
      </Fold>
      <Note title="iperf3 считает по-настоящему.">
        Клиент подключается только к узлу, где запущен <code>iperf3 -s</code>, и измеряет узкое место реального
        пути: медь Cat5 покажет ~94 Мбит/с, гигабит — ~940, Wi-Fi — ~280. Это тот же расчёт, что и у анимации
        пакетов на канвасе.
      </Note>
      <Note title="tcpdump.">
        Живой перехват кадров на интерфейсе (или <code>-i any</code>) прямо в терминале: ARP-запросы, DHCP DORA,
        DNS-запросы, TCP-рукопожатия — с таймстампами и длиной кадра. Остановка — <K>Ctrl+C</K>. Это тот же
        поток, что и во вкладке «Пакеты», но в терминальном виде.
      </Note>
      <Note title="SSH.">
        Сессия открывается, если до цели есть L3-маршрут и служба sshd запущена. Внутри сессии вы работаете в
        CLI удалённого устройства; <code>exit</code> возвращает на исходный узел. Так администрируют Cisco
        с Linux-сервера — реальный навык, а не фича симулятора.
      </Note>
      <Fold title="Типовые мини-сценарии">
        <ul>
          <li><b>Статический адрес:</b> <code>ip addr add 10.10.10.20/24 dev eth0 && ip link set eth0 up</code>, затем <code>ip route add default via 10.10.10.1</code>.</li>
          <li><b>Поиск «не резолвит»:</b> <code>resolv add 192.168.10.50</code> → <code>dig web.lab</code> → пусто? проверьте, что на сервере запущен named и запись добавлена (раздел 07).</li>
          <li><b>Кто занял порт:</b> <code>ss</code> покажет слушающие сокеты; nginx не запущен — соединение получит RST, это видно и в tcpdump.</li>
          <li><b>Замер до и после:</b> <code>iperf3 -c</code> до изменения кабеля/порта и после — цифры меняются вместе с узким местом пути.</li>
        </ul>
      </Fold>
    </>
  );
}

/* ============ 05 СЛУЖБЫ СЕРВЕРА ============ */
export function SecServices() {
  return (
    <>
      <p>
        Сервер управляется через systemd-подобный интерфейс. Остановка службы сразу меняет поведение сети: DNS
        перестаёт отвечать, nginx отвергает TCP-соединения (RST), dhcpd молчит. Это ключевой принцип
        симулятора: службы — не декорация, а часть дата-плейна.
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
      <Fold title="nginx: веб-сервер">
        <ul>
          <li><code>systemctl start nginx</code> — начинает слушать :80; соединение обслуживается настоящим TCP-хендшейком.</li>
          <li><code>nginx page &lt;html&gt;</code> — задать содержимое корневой страницы; по умолчанию отдаётся стандартная заглушка.</li>
          <li>Проверка: <code>curl http://&lt;ip&gt;</code> с любого хоста с маршрутом; в браузере оператора — по IP или имени (раздел 23).</li>
          <li><code>systemctl stop nginx</code> — клиенты получают connection refused (RST), и это видно в tcpdump.</li>
        </ul>
      </Fold>
      <Fold title="named (bind9): DNS-сервер">
        <ul>
          <li><code>named record add web.lab 192.168.10.50</code> — A-запись; <code>named record list</code> — зона.</li>
          <li>Клиенты должны иметь сервер в resolv.conf: <code>resolv add &lt;ip-сервера&gt;</code> или через DHCP (опция dns-server).</li>
          <li>Кеш: повторный <code>dig</code> отвечает из кеша клиента; <code>dig +norecurse</code> не поддерживается — симуляция резолвит сразу у настроенного сервера.</li>
        </ul>
      </Fold>
      <Fold title="dhcpd: DHCP-сервер на Linux">
        <ul>
          <li><code>dhcpd interface eth0</code> — на каком интерфейсе слушать; <code>dhcpd prefix 24</code> — маска выдаваемой сети.</li>
          <li><code>dhcpd range …</code>, <code>dhcpd gateway …</code>, <code>dhcpd dns …</code> — параметры аренды; <code>dhcpd leases</code> — таблица выданных адресов.</li>
          <li>Сервер отвечает только клиентам своего сегмента L2: если между клиентом и сервером стоит роутер, нужен DHCP-relay сценарий — или пул на самом роутере (раздел 06).</li>
        </ul>
      </Fold>
      <Fold title="sshd: удалённый доступ">
        <ul>
          <li><code>systemctl start sshd</code> — открытие :22; с других хостов доступен <code>ssh &lt;ip&gt;</code>.</li>
          <li>Внутри сессии подменяется терминал: приглашение удалённого узла, его таблицы и команды; <code>exit</code> возвращает назад.</li>
          <li>Остановленный sshd — классическая ловушка: сессия не поднимется, и это не сеть виновата, а служба.</li>
        </ul>
      </Fold>
    </>
  );
}

/* ============ 06 DHCP ============ */
export function SecDhcp() {
  return (
    <>
      <p>
        Реализована полная последовательность DORA: Discover → Offer → Request → Ack — каждый кадр виден в
        инспекторе. Клиент умеет <code>dhclient eth0</code> (и <code>dhclient -r</code> для освобождения),
        сервер отвечает из пула, выдаёт адрес, маску, шлюз и DNS, ведёт таблицу аренд, продлевает их на середине
        срока и отзывает по истечении.
      </p>
      <Fold title="Как идёт DORA — по кадрам" open>
        <T
          head={["Кадр", "Кто → кому", "Что внутри"]}
          rows={[
            ["Discover", "клиент → 255.255.255.255", "broadcast: «есть DHCP-сервер?»; MAC ff:ff:ff:ff:ff:ff"],
            ["Offer", "сервер → клиент", "предложение: адрес из пула, маска, шлюз, DNS, lease"],
            ["Request", "клиент → broadcast", "клиент принимает предложение (и отклоняет чужие сервера)"],
            ["Ack", "сервер → клиент", "подтверждение: аренда зафиксирована в binding-таблице"],
          ]}
        />
        <p>
          На канвасе Discover и Request разлетаются broadcast-ом по всему сегменту L2 — второй ПК в том же
          VLAN тоже их увидит (в его tcpdump — вперемешку с чужим трафиком, как в жизни).
        </p>
      </Fold>
      <Fold title="Настройка: три варианта сервера">
        <ul>
          <li><b>Сервер-роутер (IOS):</b> <code>ip dhcp pool LAN</code> → network / default-router / dns-server / range / lease; <code>show ip dhcp binding</code>.</li>
          <li><b>Сервер-Linux:</b> <code>dhcpd range/gateway/dns/prefix/interface</code> + <code>dhcpd leases</code>.</li>
          <li><b>Клиент-роутер (WAN):</b> <code>interface gi0/1 → ip address dhcp</code> — так роутер получает адрес от провайдера.</li>
        </ul>
        <Note kind="tip" title="Эксклюзивность пула.">
          Пул на IOS и dhcpd на Linux в одном сегменте — источник «плавающих» адресов: отвечать будет тот,
          кто быстрее. В жизни и в симуляторе для сегмента выбирается один сервер.
        </Note>
      </Fold>
      <Fold title="Аренды: продление и истечение">
        <ul>
          <li><code>lease 60</code> (в пуле IOS) задаёт срок аренды в виртуальных секундах; по умолчанию — значение пула.</li>
          <li>На середине срока клиент шлёт unicast Request (renew) — в «Пакетах» видно отличить от первичного broadcast.</li>
          <li>Истёкшая аренда отзывается: адрес возвращается в пул; <code>clear ip dhcp binding *</code> — принудительная очистка.</li>
          <li>Освобождение клиентом — <code>dhclient -r</code>: кадр DHCPRELEASE, адрес свободен.</li>
        </ul>
      </Fold>
      <Fold title="Типичные проблемы">
        <ul>
          <li><b>Адрес не выдаётся.</b> Клиент и сервер в разных VLAN/broadcast-доменах; интерфейс сервера не указан (<code>dhcpd interface</code>); пул пуст (range исчерпан).</li>
          <li><b>Адрес есть, интернета нет.</b> В аренде шлюз 0.0.0.0 — не задан <code>default-router</code>; или шлюз без NAT (раздел 08).</li>
          <li><b>«Кто-то занимает мой адрес».</b> Статический адрес попал в range пула — разведите диапазоны.</li>
          <li><b>Windows-клиент без адреса.</b> Кнопка «Получить адрес по DHCP» во вкладке «Сеть» (раздел 27) — или <code>ipconfig /renew</code>.</li>
        </ul>
      </Fold>
    </>
  );
}

/* ============ 07 DNS ============ */
export function SecDns() {
  return (
    <>
      <p>
        Имена превращаются в адреса по-настоящему: клиент хранит <code>/etc/resolv.conf</code>, шлёт UDP-запрос
        на порт 53 настроенного сервера и кеширует ответ. Симулятор различает NXDOMAIN и недоступный сервер:
        первое — «имени нет в зоне», второе — «сервер молчит».
      </p>
      <Fold title="Как резолвится имя — путь запроса" open>
        <ol>
          <li>Приложение (ping/curl/браузер) передаёт имя резолверу клиента.</li>
          <li>Резолвер смотрит кеш; нет записи — формирует DNS-запрос (UDP/53) к серверу из resolv.conf.</li>
          <li>Запрос идёт как обычный пакет: маршруты, NAT, ACL — всё применяется (ACL может резать порт 53).</li>
          <li>Сервер (named или DNS провайдера 8.8.8.8) ищет A-запись и отвечает; клиент кеширует.</li>
          <li>Приложение получает IP и продолжает работу (ICMP, TCP и т.д.).</li>
        </ol>
      </Fold>
      <Fold title="Настройка клиентов и серверов">
        <ul>
          <li>Клиент: <code>resolv add 8.8.8.8</code> — дописать сервер; <code>cat /etc/resolv.conf</code> — посмотреть список.</li>
          <li>Автоматически: опция dns-server в DHCP-пуле (IOS) или <code>dhcpd dns</code> (Linux) — адрес придёт вместе с арендой.</li>
          <li>Локальный сервер: <code>systemctl start named</code> → <code>named record add web.lab 192.168.10.50</code>.</li>
          <li>Внешний мир: облако провайдера отвечает за public-имена (example.net/example.com) и 8.8.8.8/8.8.4.4.</li>
        </ul>
        <Code title="DNS под рукой">{`dig <имя>                ! полный ответ: question, answer, server
dig <имя> @192.168.10.50  ! спросить конкретный сервер
nslookup <имя>           ! компактный вариант
ping web.lab             ! сначала резолв, потом ICMP`}</Code>
      </Fold>
      <Fold title="Типичные проблемы">
        <ul>
          <li><b>NXDOMAIN.</b> Записи нет: <code>named record list</code> на сервере — и проверьте, что спросили именно этот сервер (<code>dig @server</code>).</li>
          <li><b>Timeout.</b> Сервер недоступен: служба остановлена, ACL режет UDP/53, или между клиентом и сервером нет маршрута.</li>
          <li><b>Старый адрес.</b> Кеш: после смены записи сделайте новую проверку с другого хоста или дождитесь истечения TTL записи.</li>
          <li><b>«По IP работает, по имени нет».</b> Классика: проблема только в DNS-цепочке, а не в маршруте.</li>
        </ul>
      </Fold>
    </>
  );
}

/* ============ 08 NAT ============ */
export function SecNat() {
  return (
    <>
      <p>
        Провайдер не маршрутизирует частные сети — обратный трафик без трансляции не вернётся. NAT в
        симуляторе честный: таблица трансляций с таймерами, PAT по портам, статические публикации с
        proxy-ARP.
      </p>
      <ol>
        <li>Разметьте роли интерфейсов: <code>ip nat inside</code> / <code>ip nat outside</code>.</li>
        <li><b>PAT (overload):</b> <code>access-list 1 permit 192.168.1.0 0.0.0.255</code> → <code>ip nat inside source list 1 interface gi0/1 overload</code>. Каждый поток получает запись в таблице трансляций с таймером.</li>
        <li><b>Статический NAT:</b> <code>ip nat inside source static 192.168.1.10 203.0.113.20</code> — адрес публикуется, роутер отвечает proxy-ARP за него во внешней сети.</li>
        <li>Наблюдение: <code>show ip nat translations</code>, <code>show ip nat statistics</code>, таблица NAT во вкладке «Таблицы».</li>
      </ol>
      <Fold title="PAT шаг за шагом: что происходит с пакетом" open>
        <ol>
          <li>Пакет с 192.168.1.10 приходит на inside-интерфейс; роутер ищет маршрут к цели — он через outside.</li>
          <li>Проверяется ACL правила overload: источник в 192.168.1.0/24? Нет — трансляции не будет (и обычно не будет интернета).</li>
          <li>Создаётся запись трансляции: 192.168.1.10:12345 ⇄ 203.0.113.2:40001, таймер старта.</li>
          <li>Наружу уходит пакет с источником 203.0.113.2:40001 — провайдер видит «легальный» адрес.</li>
          <li>Ответ попадает на 203.0.113.2:40001 — роутер по таблице возвращает адрес 192.168.1.10:12345 и отправляет внутрь.</li>
        </ol>
        <p>
          Каждая трансляция видна в <code>show ip nat translations</code> с протоколом и портами; истёкшие
          записи исчезают — таймеры считаются в виртуальном времени.
        </p>
      </Fold>
      <Fold title="Статический NAT: публикация сервера">
        <ul>
          <li>Правило <code>ip nat inside source static &lt;local&gt; &lt;global&gt;</code> двунаправленное: изнутри наружу и снаружи внутрь.</li>
          <li>Провайдер не знает про 203.0.113.20 — роутер отвечает за него ARP-ом в внешней сети (proxy-ARP), и трафик приходит на него.</li>
          <li>Извне сервер доступен по global-адресу: <code>ping 203.0.113.20</code> с ISP-стороны, <code>curl http://203.0.113.20</code> — попадёте на внутренний nginx.</li>
        </ul>
        <Note kind="info" title="MikroTik-эквивалент.">
          На RouterOS то же самое выглядит как <code>/ip firewall nat add chain=dstnat … action=dst-nat</code>;
          masquerade — это PAT: <code>chain=srcnat action=masquerade</code>. Раздел 28.
        </Note>
      </Fold>
      <Fold title="Типичные ошибки">
        <ul>
          <li><b>Нет ролей интерфейсов.</b> Правило overload есть, но <code>ip nat inside/outside</code> не заданы — трансляции не создаются.</li>
          <li><b>ACL не тот.</b> <code>permit</code> не покрывает подсеть источников (маска/wildcard) — пакеты уходят без трансляции и «умирают» у провайдера.</li>
          <li><b>Обратный маршрут.</b> NAT в одну сторону: ответ вернулся, а внутри нет маршрута к сети клиента — редкий, но показательный кейс статической маршрутизации.</li>
          <li><b>Проверка.</b> <code>show ip nat statistics</code> покажет счётчики hits/misses: ноль hits — не совпал ACL или роли.</li>
        </ul>
      </Fold>
      <Note title="Реализм.">
        Провайдер не маршрутизирует частные сети: без трансляции обратный трафик не вернётся — это видно в
        инспекторе как «нет маршрута» на внешнем роутере.
      </Note>
    </>
  );
}

/* ============ 09 ACL ============ */
export function SecAcl() {
  return (
    <>
      <p>
        ACL — фильтры на интерфейсах и «источник» для PAT. Правила проверяются сверху вниз, первое
        совпадение выигрывает, в конце списка — неявный <code>deny any</code>. Отброшенные пакеты видны в
        инспекторе с указанием номера ACL и интерфейса.
      </p>
      <Code title="standard и extended ACL">{`! standard (1-99): только источник
access-list 1 permit 192.168.1.0 0.0.0.255
! extended (100-199): протокол, источник, назначение, порт
access-list 100 deny ip any host 192.168.7.50
access-list 100 permit tcp any host 192.168.7.50 eq 80
access-list 100 permit ip any any
! применение
interface gi0/1
  ip access-group 100 in        ! или out`}</Code>
      <Fold title="Standard vs extended: что выбрать" open>
        <T
          head={["Тип", "Номера", "Проверяет", "Типичное применение"]}
          rows={[
            ["standard", "1–99", "только источник", "фильтр для PAT, грубое «кому можно наружу»"],
            ["extended", "100–199", "протокол + источник + назначение + порт", "зонирование: гостям — только интернет, сервер — только 80/443"],
          ]}
        />
        <p>
          Wildcard-маска — инверсия маски сети: 0.0.0.255 = /24. <code>host X</code> — сокращение для
          <code>X 0.0.0.0</code>, <code>any</code> — для <code>0.0.0.0 255.255.255.255</code>.
        </p>
      </Fold>
      <Fold title="Порядок правил: как не выстрелить себе в ногу">
        <ul>
          <li>Правила применяются сверху вниз; первое совпадение — конец проверки. <code>permit ip any any</code> в начале списка сделает остальные правила мёртвыми.</li>
          <li>Неявный <code>deny any</code> в конце: список без последнего permit режет весь остальной трафик.</li>
          <li>Направление in/out считается относительно интерфейса роутера: <code>in</code> — кадр входит в порт, <code>out</code> — покидает его.</li>
          <li>Правило применяется к транзитному трафику и к трафику самого роутера (в него входящему) — в симуляции, как и в жизни.</li>
        </ul>
      </Fold>
      <Fold title="Готовые сценарии">
        <ul>
          <li><b>Гости без доступа к NAS:</b> <code>access-list 100 deny ip 192.168.20.0 0.0.0.255 host 192.168.10.50</code> → <code>permit ip any any</code>; на подынтерфейс/сабинтерфейс VLAN 20.</li>
          <li><b>Сервер только веб:</b> <code>permit tcp any host 10.10.10.100 eq 80</code> + <code>deny ip any host 10.10.10.100</code> — SSH и прочее на сервер не пролезут.</li>
          <li><b>PAT-фильтр:</b> <code>access-list 1 permit 10.10.10.0 0.0.0.255</code> в правиле overload — «кто имеет право выходить наружу».</li>
        </ul>
      </Fold>
      <Fold title="Отладка ACL">
        <ul>
          <li><code>show access-lists</code> — правила и счётчики совпадений: если counter не растёт, трафик не доходит до списка (или список не на том интерфейсе).</li>
          <li>Инспектор пакетов, фильтр «Только отброшенные»: причина дропа содержит номер ACL и направление.</li>
          <li>Сняли список? <code>no ip access-group 100 in</code> на интерфейсе — и трафик пойдёт.</li>
        </ul>
      </Fold>
      <Note title="Где ещё живёт ACL.">
        ACL также используется как фильтр для PAT-правила (см. раздел 08) — один список может и выпускать
        сеть в интернет, и запрещать отдельные назначения, если применён на интерфейсе.
      </Note>
    </>
  );
}

/* ============ 10 OSPF ============ */
export function SecOspf() {
  return (
    <>
      <p>
        OSPFv2 реализован поверх DES: hello-протокол (5/20 с в сжатом тайминге симуляции), смежность по модели
        point-to-point, Router-LSA с лавинной рассылкой и SPF-Дейкстра. Маршруты устанавливаются с
        административной дистанцией 110 и отображаются в <code>show ip route</code> кодом <code>O</code>{" "}
        (<code>O 172.16.22.0/24 [110/12] via …</code>). Вся сходимость детерминирована: таймеры и порядок
        обработки идут через очередь событий движка.
      </p>
      <Fold title="Как поднимается соседство" open>
        <ol>
          <li><b>Hello.</b> Роутеры с network-стейтментами шлют hello на multicast 224.0.0.5 каждые 5 виртуальных секунд.</li>
          <li><b>2-WAY.</b> Увидели друг друга в hello (router-id, area совпадают) — соседи.</li>
          <li><b>Exchange → FULL.</b> Обмен LSDB, синхронизация — смежность установлена (в логе <code>%OSPF-5-ADJCHG</code>).</li>
          <li><b>SPF.</b> Каждая сторона строит дерево Дейкстры от себя и кладёт маршруты в таблицу с метрикой [110/cost].</li>
        </ol>
        <Code title="router ospf">{`router ospf 1                          ! запуск процесса (config-router)
router-id 3.3.3.3                      ! идентификатор (по умолчанию — старший IP)
network 10.0.23.0 0.0.0.3 area 0       ! wildcard-маска, как в реальном IOS
network 192.168.30.0 0.0.0.255 area 0
passive-interface gi0/1                ! анонс без hello (для LAN-интерфейсов)
no router ospf 1                       ! снять процесс целиком`}</Code>
      </Fold>
      <Fold title="LSDB и лавина Router-LSA">
        <p>
          Каждый роутер описывает себя и свои связи Router-LSA и рассылает её всем соседям, те — дальше:
          за несколько виртуальных секунд у всех узлов area одна и та же LSDB. Посмотреть её:{" "}
          <code>show ip ospf database</code> — строки «кто → кого анонсирует → метрика связи».
        </p>
        <ul>
          <li>Изменение топологии (упал линк) → новая LSA → лавина → пересчёт SPF — маршрут перестроится автоматически.</li>
          <li>Сравнение LSDB двух роутеров — способ найти «потерянную» область: если базы разные, лавина ещё идёт или соседство оборвано.</li>
        </ul>
      </Fold>
      <Fold title="Метрики и выбор маршрута">
        <ul>
          <li>Cost = сумма стоимости исходящих интерфейсов вдоль пути; у симулятора стоимости фиксированы по типу порта.</li>
          <li>При равном cost — по router-id вышестоящего узла; итог всегда детерминирован при одном seed.</li>
          <li>Статический маршрут (дистанция 1) всегда бьёт OSPF-маршрут: <code>S</code> против <code>O</code> в show ip route.</li>
        </ul>
      </Fold>
      <Fold title="show-команды OSPF">
        <Code title="show ip ospf …">{`show ip ospf                  ! сводка процесса: Router ID, соседи, LSA
show ip ospf neighbor         ! таблица соседей и состояний (FULL / INIT / 2WAY)
show ip ospf interface brief  ! OSPF на интерфейсах: area, cost, nbrs
show ip ospf database         ! LSDB: Router-LSA каждого узла и его связи
show ip protocols             ! активные протоколы маршрутизации`}</Code>
      </Fold>
      <Fold title="Типичные проблемы">
        <ul>
          <li><b>Соседей нет.</b> Не совпадает area в network-стейтментах; интерфейс пассивный; hello режет ACL (проверьте multicast 224.0.0.5 не под фильтром).</li>
          <li><b>2-WAY, не FULL.</b> LSDB не синхронизируется: обычно «половинка» network-стейтмента — один роутер анонсирует сеть, второй нет.</li>
          <li><b>Маршрутов нет при живых соседях.</b> Сеть не попадает ни в один network — роутер о ней не анонсирует.</li>
          <li><b>«Прыгающий» трафик.</b> Два пути с равным cost — пакет идёт по одному из них; посмотрите SPF-дерево в show ip ospf и подправьте cost.</li>
        </ul>
      </Fold>
      <Note title="Смотрите вживую.">
        <code>%OSPF-5-ADJCHG</code> появляется в логе при установке/разрыве смежности; соседа можно «уронить»
        выдернув кабель — маршруты пересчитаются через SPF. Таблица соседей дублируется во вкладке «Таблицы»
        (раздел OSPF).
      </Note>
    </>
  );
  <Note kind="info" title="IPv6?">
    Для сетей IPv6 в SA Labs реализован полноценный <b>OSPFv3</b> — соседства, LSDB и SPF поверх
    IPv6-транспорта. Настройка и проверка — в разделе <Link href="/documentation#ipv6">36 «IPv6 и OSPFv3»</Link>.
  </Note>
}

/* ============ 11 L3 ============ */
export function SecL3() {
  return (
    <>
      <p>
        <b>Коммутатор L3</b> — это коммутатор L2 плюс SVI-интерфейсы. Классическая схема «интер-VLAN на одной
        коробке»: порты разводятся по VLAN, создаётся <code>interface vlan N</code> с адресом-шлюзом, включается{" "}
        <code>ip routing</code>. SVI поднимается только тогда, когда в VLAN есть активный (forwarding) порт.
        OSPF можно запускать на SVI — процесс общий с роутерами.
      </p>
      <Fold title="Интер-VLAN на L3: базовый пример" open>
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
        <p>
          После <code>ip routing</code> хосты разных VLAN ходят друг к другу через этот коммутатор: шлюз у
          хостов — адрес SVI своего VLAN. Без него пакеты между VLAN будут упираться в «нет маршрута».
        </p>
      </Fold>
      <Fold title="SVI не поднимается — что проверить">
        <ul>
          <li>В VLAN нет forwarding-порта: access-порт не назначен, или все порты VLAN заблокированы STP.</li>
          <li>Порт к аплинку — trunk без этого VLAN в allowed-списке (на симуляторном trunk разрешены все, но проверьте <code>show vlan brief</code>).</li>
          <li><code>ip routing</code> не включён — SVI есть, маршрутизация между ними не работает.</li>
        </ul>
      </Fold>
      <Fold title="Router-on-a-stick vs SVI: что когда">
        <T
          head={["Схема", "Оборудование", "Как выглядит", "Когда выбирать"]}
          rows={[
            ["SVI на L3", "коммутатор L3", "interface vlan N на свитче; трафик между VLAN локален", "средний офис: один ящик и маршрутизирует, и коммутирует"],
            ["Router-on-a-stick", "L2 + роутер", "trunk к роутеру + сабинтерфейсы gi0/1.N (раздел 25)", "учебный кейс или когда маршрутизатор отдельно"],
            ["Отдельный роутер на VLAN", "L2 + роутер(ы)", "по физическому порту на VLAN", "много трафика между этажами, строгая сегментация"],
          ]}
        />
      </Fold>
      <Note kind="tip" title="Связка с OSPF.">
        SVI можно включить в OSPF network-стейтментом — тогда маршруты между этажами раздаются динамически,
        и конфигурация сводится к «vlan + interface vlan + router ospf».
      </Note>
    </>
  );
}

/* ============ 12 ДИАГНОСТИКА ============ */
export function SecDiagnostics() {
  return (
    <>
      <p>
        Диагностический набор симулятора — это то, чем вы будете пользоваться в 80% времени: инспектор
        пакетов с разбором заголовков и причин дропов, живые таблицы устройств, трассировка «от и до»,
        генератор неисправностей и браузер оператора.
      </p>
      <Fold title="ping и traceroute">
        <ul>
          <li><b>ping</b> — по IP и по имени; <code>-c N</code> на Linux; Ctrl+C прерывает. Отрицательный результат — тоже диагноз: «unreachable» ≠ «timeout».</li>
          <li><b>Ping-инструмент с ПКМ</b> — правый клик по устройству → «Ping отсюда…» → клик по цели. Запускается настоящий ping на устройстве-источнике: каждый echo/reply и ARP-запрос — реальные кадры, которые анимируются на канвасе; путь подсвечивается, источник и цель помечаются бейджами SRC/DST, в плавающей карточке растёт живой прогресс с RTT, а вывод печатается в терминал источника.</li>
          <li><b>traceroute</b> — на Linux и в IOS; видны промежуточные хопы по TTL и время отклика. Место, где поток обрывается, — кандидат в проблему.</li>
          <li>Режим «Маршруты» (клавиша 5) подсвечивает L3-путь по настоящим таблицам маршрутизации — раздел 14.</li>
        </ul>
      </Fold>
      <Fold title="Инспектор пакетов" open>
        <p>
          Вкладка «Пакеты» — лента всех кадров с полным разбором заголовков (Ethernet → IP → TCP/UDP/ICMP →
          приложение). Фильтры: по устройству, по типу, «только отброшенные». Кнопка «Проследить путь»
          включает режим «М» на канвасе: цепочка узлов с номерами, бегущий пакет и аннотации обработки на
          каждом хопе (ARP-кэш, выбор маршрута, ACL, NAT, VLAN/STP, доставка).
        </p>
        <T
          head={["Причина дропа", "Что означает", "Куда смотреть"]}
          rows={[
            ["link down", "кабель выдернут или порт погашен", "цвет линка на канвасе, show interfaces"],
            ["interface down", "порт административно выключен", "no shutdown на интерфейсе"],
            ["VLAN mismatch", "концы линка в разных VLAN / trunk не пропускает", "show vlan brief, режим «Рентген» (4)"],
            ["STP-состояние", "порт блокирован избыточной топологией", "show spanning-tree"],
            ["TTL exceeded", "петля маршрутизации или слишком длинный путь", "show ip route обоих концов"],
            ["no route", "нет записи в таблице маршрутов", "ip route / OSPF-настройка"],
            ["ACL deny", "пакет срезан списком доступа", "show access-lists, счётчики правил"],
            ["NAT no translation", "обратный трафик без записи трансляции", "show ip nat translations"],
          ]}
        />
      </Fold>
      <Fold title="Таблицы устройств">
        <p>
          Вкладка «Таблицы» агрегирует состояние: интерфейсы (с ролями NAT и ACL), ARP, MAC, маршруты
          (включая код O для OSPF), VLAN, DHCP-аренды, NAT-трансляции, списки ACL, OSPF-соседи, LLDP-соседи, службы.
          Это те же данные, что отдают show-команды, но в табличном виде для всех узлов сразу.
        </p>
      </Fold>
      <Fold title="Как работает анимация пакетов">
        <p>
          Каждый кадр в симуляторе — событие DES с честной задержкой: сериализация по скорости линка
          (Fast Ethernet ощутимо медленнее гигабита), распространение по длине кабеля и очередь порта —
          если среда занята, кадр ждёт освобождения. Пакеты на канвасе окрашены по протоколу
          (ARP, DHCP, DNS, TCP/HTTP, ICMP echo/reply, ошибки ICMP), а при доставке устройство отвечает
          пульсом с подписью действия: «маршрутизация: TTL 64→63», «коммутация L2: изучение MAC»,
          «ICMP echo → генерация reply». Роутеры с равнозначными маршрутами (ECMP) направляют пакеты
          через наименее загруженный линк — при очереди на основном пути трафик уходит обходным плечом.
        </p>
      </Fold>
      <Fold title="Стек протоколов">
        <T
          head={["Слой", "Протоколы", "Реализация"]}
          rows={[
            ["L2", "Ethernet II, VLAN 802.1Q, STP, ARP, LLDP (802.1AB)", "изучение MAC и flooding, ретрансмиссии ARP (3 запроса), gratuitous ARP после DHCP, BPDU каждые 2 с, LLDP-анонсы каждые 30 с (TTL 120 с)"],
            ["L3", "IPv4, ICMP, DHCP (DORA + продление), OSPFv2", "TTL и time-exceeded, unreachable (net/host), ECMP по равной стоимости, hello/dead/LSA/SPF по RFC 2328 (P2P-модель)"],
            ["L4", "TCP, UDP", "3-way handshake, FIN/RST, ретрансмиссия SYN; порты и таймауты NAT"],
            ["L7", "DNS (A + кэш), HTTP/1.1, DHCP-опции", "запрос → резолв → запрос страницы; службы named/nginx/dhcpd"],
            ["NAT/ACL", "NAT overload и static, стандартные/расширенные ACL", "трансляция ICMP id и портов, проверка in/out на интерфейсах"],
          ]}
        />
        <Note kind="tip" title="LLDP vs CDP.">
          <code>show lldp neighbors</code> — открытый стандарт 802.1AB, таблица собирается настоящими
          анонсами и стареет по TTL; <code>show cdp neighbors</code> — фирменный Cisco, показывает соседей
          по физическим кабелям. Для поиска «кто где воткнут» полезны обе.
        </Note>
      </Fold>
      <Fold title="Генератор неисправностей">
        <p>
          Кнопка «Сломать сеть» вносит случайную аварию: шлюз, интерфейс, VLAN, маршрут, служба, ACL или
          network-стейтмент OSPF. Найдите и устраните — лучший способ отработать методику: сверху вниз,
          от L1 к L7.
        </p>
        <Note kind="tip" title="Методика поиска.">
          1) link/физика (цвет кабеля) → 2) интерфейсы и адреса → 3) маршруты → 4) службы и NAT → 5) ACL.
          На каждом шаге инструмент один: show-команды + инспектор с фильтром «только отброшенные».
        </Note>
      </Fold>
      <Fold title="Браузер оператора">
        <p>
          Плавающее окно с адресной строкой: веб-интерфейсы устройств доступны только если у них есть IP,
          питание, ОС и слушающий сервис (PVE на :8006 с предупреждением о самоподписанном сертификате;
          nginx на :80; страницы управления роутеров и принтера). Иначе — честные ошибки: timeout,
          connection refused, unresolved. Каталог веб-интерфейсов — раздел 23.
        </p>
      </Fold>
    </>
  );
}

/* ============ 13 МИССИИ ============ */
export function SecMissions() {
  return (
    <>
      <p>
        Миссии проверяют <b>конечное состояние сети</b>, а не последовательность команд: автогрейдер
        прогоняет проверки в виртуальном времени и сверяет результат. Вы можете решить лабораторию
        любым путём — важен итог.
      </p>
      <Fold title="Типы проверок автогрейдера" open>
        <T
          head={["Тип", "Что проверяет"]}
          rows={[
            ["ping", "связность «от-до» (с expect: fail — отрицательные проверки)"],
            ["dhcp-lease", "клиент получил аренду в нужной подсети"],
            ["dns-resolves", "имя резолвится в ожидаемый адрес"],
            ["http-ok", "HTTP 200 от веб-сервера"],
            ["iface-up", "интерфейс поднят"],
            ["ip-in-subnet", "адрес интерфейса в заданной подсети"],
            ["route-exists", "маршрут в таблице (статика или OSPF)"],
            ["vlan-access / vlan-trunk-allows", "порт в VLAN / trunk пропускает VLAN"],
            ["ospf-neighbor-count", "число смежностей OSPF"],
            ["ip-routing-enabled", "включена маршрутизация (L3/SVI)"],
            ["service-state", "служба запущена/остановлена"],
            ["acl-present", "ACL существует и применяется"],
            ["nat-translation", "есть трансляция NAT"],
          ]}
        />
      </Fold>
      <Fold title="Экзамен и подсказки">
        <ul>
          <li>Кнопка «Начать экзамен» включает таймер лаборатории и прячет подсказки и эталонные решения. По истечении времени выполняется автопроверка с отчётом.</li>
          <li>Подсказки раскрываются по шагам: сначала направление мысли, потом команда.</li>
          <li>Отчёт автогрейдера показывает каждую проверку: passed/failed с фактическим значением — по нему видно, что именно не сошлось.</li>
        </ul>
      </Fold>
      <Fold title="Преподавателю: как использовать лабы">
        <ul>
          <li>15 лабораторий от домашней сети до spine-leaf: выдавайте их как практику — проверка автоматическая.</li>
          <li>Режим экзамена с таймером — для контрольных; генератор неисправностей — для «найди и почини».</li>
          <li>Свой сценарий — это JSON-файл лаборатории (раздел 16): узлы, связи, миссии и проверки в одном файле, который можно раздать студентам.</li>
          <li>Снимки состояния позволяют «заморозить» правильный стенд и раздавать его как точку старта.</li>
        </ul>
      </Fold>
      <Note kind="ok" title="Экзамен.">
        Таймер и скрытые подсказки включаются одной кнопкой; автопроверка в конце ставит зачёт/незачёт по
        фактическому состоянию сети — переписать результат нельзя, сеть либо работает, либо нет.
      </Note>
    </>
  );
}
