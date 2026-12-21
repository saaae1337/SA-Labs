/* SA Labs — лендинг на фирменной дизайн-системе «Workbench»,
   ориентированной на системных администраторов.
   Частицы с кольцом курсора, печатающиеся заголовки, волна иконок,
   слайдер кейсов с кастомным курсором, морф-частицы, тёмный download. */
import type { Viewport } from "next";
import Landing from "@/components/landing/sa/Landing";
import "./landing-sa.css";


export const viewport: Viewport = { themeColor: "#ffffff", width: "device-width", initialScale: 1 };

/* Material Symbols Rounded — открытый набор иконок;
   подключаем напрямую, чтобы лигатуры работали без лишних зависимостей */
const MATERIAL_ICONS_HREF =
  "https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@24,400,0,0&icon_names=arrow_back,arrow_forward,arrow_outward,arrow_upward,auto_awesome,bolt,bug_report,cable,check,check_circle,chevron_right,close,cloud,code,co_present,content_copy,desktop_windows,dns,expand_more,hub,info,lan,lightbulb,list,memory,menu,monitor_heart,notifications,north_east,pause,play_arrow,power,print,public,radio_button_unchecked,router,search,security,settings_ethernet,storage,terminal,unfold_less,unfold_more,vpn_lock,warning&display=block";

export default function LandingPage() {
  return (
    <>
      <link rel="stylesheet" href={MATERIAL_ICONS_HREF} />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      <Landing />
    </>
  );
}
