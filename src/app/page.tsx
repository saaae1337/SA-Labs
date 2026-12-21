/* SA Labs — лендинг на фирменной дизайн-системе «Workbench»,
   ориентированной на системных администраторов.
   Частицы с кольцом курсора, печатающиеся заголовки, волна иконок,
   слайдер кейсов с кастомным курсором, морф-частицы, тёмный download. */
import type { Viewport } from "next";
import Landing from "@/components/landing/sa/Landing";
import "./landing-sa.css";


export const viewport: Viewport = { themeColor: "#ffffff", width: "device-width", initialScale: 1 };

/* Иконки — инлайновый SVG-набор (components/landing/sa/Ico.tsx):
   без внешнего CDN-запроса, без «сырых лигатур» при медленной сети. */

export default function LandingPage() {
  return (
    <>
      <Landing />
    </>
  );
}
