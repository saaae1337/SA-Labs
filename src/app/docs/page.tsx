import type { Metadata } from "next";
import DocsPage from "@/components/docs/DocsPage";
import "../landing-ag.css";
import "./docs-ag.css";

/* HTML всегда свежий: старый HTML ссылается на хешированные чанки, удалённые новым билдом */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Документация — SA Labs",
  description:
    "Руководство пользователя SA Labs: быстрый старт, каталог устройств, CLI-справочник Cisco IOS (включая OSPF и L3-коммутатор) и Linux, службы, DHCP/DNS/NAT/ACL, режимы канваса, журнал и снимки, миссии и экзамены, формат лабораторий JSON, кабели и PDU, Proxmox VE, горячие клавиши и устройство DES-ядра.",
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
