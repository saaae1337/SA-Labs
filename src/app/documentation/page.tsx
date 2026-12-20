import type { Metadata } from "next";
import DocsPage from "@/components/docs/DocsPage";
import "../landing-sa.css";
import "./docs-sa.css";

/* HTML всегда свежий: старый HTML ссылается на хешированные чанки, удалённые новым билдом */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Документация — SA Labs",
  description:
    "Руководство пользователя SA Labs в 33 сворачиваемых разделах: быстрый старт, каталог устройств, CLI-справочники Cisco IOS, Linux, MikroTik RouterOS и OpenWrt, службы, DHCP/DNS/NAT/ACL/OSPF, режимы канваса, журнал и снимки, формат лабораторий JSON, кабели и PDU, Proxmox VE, Wi-Fi, Windows 11 и Server, крупные топологии, FAQ и устройство DES-ядра. Каждый раздел и подраздел сворачиваются по клику.",
};

/* Material Symbols Rounded — те же иконки, что на лендинге */
const MATERIAL_ICONS_HREF =
  "https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200&display=block";

export default function Docs() {
  return (
    <>
      <link rel="stylesheet" href={MATERIAL_ICONS_HREF} />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      <DocsPage />
    </>
  );
}
