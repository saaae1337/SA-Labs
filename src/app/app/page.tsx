import AppClient from "./AppClient";

/* HTML всегда свежий: старый HTML ссылается на хешированные чанки, удалённые новым билдом.
   force-dynamic снимает s-maxage=31536000, который Next ставит prerender-страницам. */
export const dynamic = "force-dynamic";

export default function SimulatorPage() {
  return <AppClient />;
}
