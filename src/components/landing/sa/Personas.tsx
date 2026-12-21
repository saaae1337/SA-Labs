"use client";

/* «Построен для практиков» — три роли и три честных сценария.
   Компактные карточки вместо карусели: никакой пустой сцены,
   каждая карточка отвечает на вопрос «что здесь моё». */

import Link from "next/link";
import Reveal from "./Reveal";
import Ico from "./Ico";

const PERSONAS = [
  {
    icon: "desktop_windows",
    role: "Сисадмин",
    tags: ["VLAN", "DHCP", "NAT"],
    copy: "Офис как в жизни: VLAN на доступных коммутаторах, DHCP-аренды, masquerade на gw-01 и честный «порт закрыт».",
    cta: "Открыть симулятор",
    href: "/app",
  },
  {
    icon: "hub",
    role: "Сетевой инженер",
    tags: ["OSPF", "STP", "ACL"],
    copy: "OSPF: hello, смежности, LSDB и SPF по-настоящему. STP с таймерами, ACL на живом потоке кадров.",
    cta: "Смотреть лаборатории",
    href: "/app",
  },
  {
    icon: "co_present",
    role: "Преподаватель",
    tags: ["44 миссии", "экзамен", "автогрейдер"],
    copy: "44 миссии с автопроверкой, режим экзамена, генератор неисправностей и снимки с откатом.",
    cta: "Методика в документации",
    href: "/documentation",
  },
];

export default function Personas() {
  return (
    <section className="sa-personas" id="cases">
      <div className="sa-deco sa-personas-dots" data-para="-0.06" aria-hidden="true" />
      <div className="sa-container">
        <Reveal>
          <div className="sa-personas-head">
            <h2 className="sa-h2">Построен для практиков</h2>
            <p className="sa-body muted">
              Три роли — три честных сценария. Пакет всегда считается по-настоящему:
              по таблицам, TTL и таймерам.
            </p>
          </div>
        </Reveal>
        <div className="sa-persona-grid">
          {PERSONAS.map((p, i) => (
            <Reveal key={p.role} delay={i * 90}>
              <article className="sa-persona">
                <span className="sa-persona-ico" aria-hidden="true">
                  <Ico n={p.icon} />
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
                  <Ico n="arrow_forward" />
                </Link>
              </article>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
