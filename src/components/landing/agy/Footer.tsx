"use client";

/* Футер «Antigravity»: колонки ссылок, гигантский живой вордмарк,
   правовая строка. Общий для лендинга и документации. */

import Link from "next/link";
import Reveal from "./Reveal";

export default function Footer() {
  return (
    <footer className="agy-footer">
      <div className="agy-container">
        <div className="agy-footer-grid">
          <p className="agy-footer-title">Experience liftoff для сисадминов</p>
          <nav className="agy-footer-col" aria-label="Продукт">
            <p className="agy-caption">Продукт</p>
            <Link href="/app">Симулятор</Link>
            <a href="/#features">Возможности</a>
            <a href="/#cases">Кейсы</a>
            <a href="/#releases">Дорожная карта</a>
          </nav>
          <nav className="agy-footer-col" aria-label="Ресурсы">
            <p className="agy-caption">Ресурсы</p>
            <Link href="/documentation">Документация</Link>
            <a
              href="https://github.com/saaae1337/SA-Labs/blob/main/CHANGELOG.md"
              target="_blank"
              rel="noopener noreferrer"
            >
              Changelog
            </a>
            <a href="https://github.com/saaae1337/SA-Labs/issues" target="_blank" rel="noopener noreferrer">
              Issues
            </a>
            <a href="https://github.com/saaae1337/SA-Labs" target="_blank" rel="noopener noreferrer">
              GitHub ↗
            </a>
          </nav>
        </div>
        <Reveal>
          <div className="agy-footer-mark" aria-hidden="true">
            <span>S</span>
            <span>A</span>
            <span className="agy-footer-mark-gap" />
            <span className="mk-tilt">L</span>
            <span>a</span>
            <span>b</span>
            <span className="mk-up">s</span>
          </div>
        </Reveal>
        <div className="agy-footer-bottom">
          <span className="agy-footer-logo">
            <span className="material-symbols-rounded">hub</span>
            SA&nbsp;Labs
          </span>
          <nav className="agy-footer-legal" aria-label="Правовая информация">
            <span>MIT License</span>
            <span>© 2026 SA Labs</span>
            <span>open-source network simulator</span>
          </nav>
          <nav className="agy-footer-social" aria-label="SA Labs на GitHub">
            <a href="https://github.com/saaae1337/SA-Labs" target="_blank" rel="noopener noreferrer" aria-label="GitHub">
              <span className="material-symbols-rounded">code</span>
            </a>
            <a href="https://github.com/saaae1337/SA-Labs/issues" target="_blank" rel="noopener noreferrer" aria-label="Issues">
              <span className="material-symbols-rounded">bug_report</span>
            </a>
            <a href="https://github.com/saaae1337/SA-Labs/releases" target="_blank" rel="noopener noreferrer" aria-label="Releases">
              <span className="material-symbols-rounded">notifications</span>
            </a>
          </nav>
        </div>
      </div>
    </footer>
  );
}
