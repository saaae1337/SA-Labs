import type { Metadata, Viewport } from "next";
import { Manrope, IBM_Plex_Sans, IBM_Plex_Mono, Onest, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import PwaRegister from "@/components/sim/PwaRegister";

const display = Manrope({
  subsets: ["latin", "cyrillic"],
  weight: ["500", "700", "800"],
  variable: "--font-display",
});
const sans = IBM_Plex_Sans({
  subsets: ["latin", "cyrillic"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
});
const mono = IBM_Plex_Mono({
  subsets: ["latin", "cyrillic"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
});
/* Шрифты лендинга (в стиле Google Sans Flex): Onest — геометрический гротеск с кириллицей */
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
      className={`${display.variable} ${sans.variable} ${mono.variable} ${landingSans.variable} ${landingMono.variable}`}
    >
      <body>
        {children}
        <PwaRegister />
      </body>
    </html>
  );
}
