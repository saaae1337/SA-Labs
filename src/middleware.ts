import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/* HTML страниц не кешируется: старый HTML ссылается на хешированные чанки,
   которые новый билд удаляет — пользователь получал сломанную страницу из кеша.
   Next сам проставляет s-maxage=31536000 на HTML (headers() из next.config
   перезаписывается), поэтому ставим no-store в middleware. */
export function middleware(_req: NextRequest) {
  const res = NextResponse.next();
  res.headers.set("Cache-Control", "no-store, must-revalidate");
  res.headers.set("X-Mw", "hit");
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|icons|manifest.webmanifest|sw.js).*)"],
};
