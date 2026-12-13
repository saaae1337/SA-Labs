import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";
import PwaRegister from "@/components/sim/PwaRegister";

export const metadata: Metadata = {
  title: "SA Labs — веб-симулятор сетей",
  description:
    "Открытый веб-симулятор компьютерных сетей: от первого кабеля в домашней сети до маршрутизации между офисами. Cisco IOS CLI, Linux, ARP, ICMP, VLAN, STP — всё в браузере.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/icons/icon-192.png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#0a0e1a",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>
        {children}
        <PwaRegister />
      </body>
    </html>
  );
}
