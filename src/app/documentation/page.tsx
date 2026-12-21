import type { Metadata } from "next";
import DocsPage from "@/components/docs/DocsPage";
import "../landing-sa.css";
import "./docs-sa.css";


export const metadata: Metadata = {
  title: "Документация — SA Labs",
  description:
    "Руководство пользователя SA Labs в 33 сворачиваемых разделах: быстрый старт, каталог устройств, CLI-справочники Cisco IOS, Linux, MikroTik RouterOS и OpenWrt, службы, DHCP/DNS/NAT/ACL/OSPF, режимы канваса, журнал и снимки, формат лабораторий JSON, кабели и PDU, Proxmox VE, Wi-Fi, Windows 11 и Server, крупные топологии, FAQ и устройство DES-ядра. Каждый раздел и подраздел сворачиваются по клику.",
};

/* Material Symbols Rounded — те же иконки, что на лендинге */
const MATERIAL_ICONS_HREF =
  "https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@24,400,0,0&icon_names=arrow_back,arrow_forward,arrow_outward,arrow_upward,auto_awesome,bolt,bug_report,cable,check,check_circle,chevron_right,close,cloud,code,co_present,content_copy,desktop_windows,dns,expand_more,hub,info,lan,lightbulb,list,memory,menu,monitor_heart,notifications,north_east,pause,play_arrow,power,print,public,radio_button_unchecked,router,search,security,settings_ethernet,storage,terminal,unfold_less,unfold_more,vpn_lock,warning&display=block";

export default function Docs() {
  return (
    <>
      <link rel="stylesheet" href={MATERIAL_ICONS_HREF} />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      <DocsPage />
    </>
  );
}
