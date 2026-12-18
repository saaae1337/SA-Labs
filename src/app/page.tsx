/* SA Labs — лендинг на фирменной дизайн-системе «Workbench»,
   ориентированной на системных администраторов.
   Частицы с кольцом курсора, печатающиеся заголовки, волна иконок,
   слайдер кейсов с кастомным курсором, морф-частицы, тёмный download. */
import type { Viewport } from "next";
import Landing from "@/components/landing/sa/Landing";
import "./landing-sa.css";

/* HTML всегда свежий: старый HTML ссылается на хешированные чанки, удалённые новым билдом */
export const dynamic = "force-dynamic";

export const viewport: Viewport = { themeColor: "#ffffff", width: "device-width", initialScale: 1 };

/* Material Symbols Rounded — открытый набор иконок;
   подключаем напрямую, чтобы лигатуры работали без лишних зависимостей */
const MATERIAL_ICONS_HREF =
  "https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200&display=block";

export default function LandingPage() {
  return (
    <>
      <link rel="stylesheet" href={MATERIAL_ICONS_HREF} />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      <Landing />
    </>
  );
}
