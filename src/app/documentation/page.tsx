import type { Metadata } from "next";
import DocsPage from "@/components/docs/DocsPage";
import "../landing-sa.css";
import "./docs-sa.css";


export const metadata: Metadata = {
  title: "Документация — SA Labs",
  description:
    "Руководство пользователя SA Labs в 33 сворачиваемых разделах: быстрый старт, каталог устройств, CLI-справочники Cisco IOS, Linux, MikroTik RouterOS и OpenWrt, службы, DHCP/DNS/NAT/ACL/OSPF, режимы канваса, журнал и снимки, формат лабораторий JSON, кабели и PDU, Proxmox VE, Wi-Fi, Windows 11 и Server, крупные топологии, FAQ и устройство DES-ядра. Каждый раздел и подраздел сворачиваются по клику.",
};


export default function Docs() {
  return (
    <>
      <DocsPage />
    </>
  );
}
