"use client";

/* «Построен для практиков» — три роли и три честных сценария.
   Компактные карточки вместо карусели: никакой пустой сцены,
   каждая карточка отвечает на вопрос «что здесь моё». */

import Link from "next/link";
import Reveal from "./Reveal";

const PERSONAS = [
  {
    icon: "desktop_windows",
    role: "Сисадмин",
    tags: ["VLAN", "DHCP", "NAT"],
    copy: "Домашняя и офисная сеть как в жизни: VLAN на доступных коммутаторах, DHCP-аренды, masquerade на gw-01 и честный «порт закрыт», когда служба не слушает.",
    cta: "Открыть симулятор",
    href: "/app",
  },
  {
    icon: "hub",
    role: "Сетевой инженер",
    tags: ["OSPF", "STP", "ACL"],
    copy: "OSPF: hello-пакеты, смежности, лавина LSDB и SPF-Дейкстра — с show ip ospf neighbor. STP с таймерами и ACL standard/extended на реальном потоке кадров.",
    cta: "Смотреть лаборатории",
    href: "/app",
  },
  {
    icon: "co_present",
    role: "Преподаватель",
    tags: ["34 миссии", "экзамен", "автогрейдер"],
    copy: "34 миссии в 13 лабораториях с автопроверкой конечного состояния: режим экзамена с таймером, генератор неисправностей, снимки с диффом и откатом.",
    cta: "Методика в документации",
    href: "/documentation",
  },
];

export default function Personas() {
  return (
    <section className="sa-personas" id="cases">
      <div className="sa-container">
        <Reveal>
          <div className="sa-personas-head">
            <h2 className="sa-h2">Построен для практиков</h2>
            <p className="sa-body muted">
              SA Labs доверяют там, где важна правда о сети: каждый работает в своём сценарии,
              а пакет всегда считается по-настоящему — по таблицам, TTL и таймерам.
            </p>
          </div>
        </Reveal>
        <div className="sa-persona-grid">
          {PERSONAS.map((p, i) => (
            <Reveal key={p.role} delay={i * 90}>
              <article className="sa-persona">
                <span className="sa-persona-ico" aria-hidden="true">
                  <span className="material-symbols-rounded">{p.icon}</span>
                </span>
                <h3 className="sa-persona-role">{p.role}</h3>
                <p className="sa-persona-copy">{p.copy}</p>
                <div className="sa-persona-tags">
                  {p.tags.map((t) => (
                    <span key={t} className="sa-chip">
                      {t}
                    </span>
                  ))}
                </div>
                <Link href={p.href} className="sa-persona-cta">
                  {p.cta}
                  <span className="material-symbols-rounded">arrow_forward</span>
                </Link>
              </article>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
