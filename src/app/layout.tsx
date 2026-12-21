import type { Metadata, Viewport } from "next";
import { Onest, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import PwaRegister from "@/components/sim/PwaRegister";

/* Единственные две семьи на всём сайте: UI — Onest, данные — JetBrains Mono.
   Раньше здесь жили ещё Manrope и IBM Plex Sans/Mono (10+ woff2-файлов,
   ~150 КБ на каждую холодную загрузку), но ни одна из них нигде не
   использовалась — CSS ссылается только на --font-landing-*. */
const landingSans = Onest({
  subsets: ["latin", "cyrillic"],
  variable: "--font-landing-sans",
});
const landingMono = JetBrains_Mono({
  subsets: ["latin", "cyrillic"],
  variable: "--font-landing-mono",
});

export const metadata: Metadata = {
  title: "SA Labs — веб-симулятор сетей",
  description:
    "Открытый веб-симулятор компьютерных сетей: Cisco IOS CLI и Linux, DHCP, DNS, NAT/PAT, ACL, VLAN, STP, HTTP — дискретно-событийное ядро прямо в браузере. Без установки, офлайн-ready PWA.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/icons/icon-192.png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="ru"
      data-scroll-behavior="smooth"
      className={`${landingSans.variable} ${landingMono.variable}`}
    >
      <body>
        {children}
        <PwaRegister />
      </body>
    </html>
  );
}
