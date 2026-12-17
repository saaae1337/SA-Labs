import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  reactStrictMode: false,
  /* превью-шлюз открывает сайт со своего домена — разрешаем dev-ресурсы _next */
  allowedDevOrigins: ["*.space-z.ai"],
  /* WAF превью-шлюза блокирует точный путь /docs (правило «чувствительных путей»),
     поэтому документация живёт на /documentation; /docs мягко переведём на неё */
  async redirects() {
    return [{ source: "/docs", destination: "/documentation", permanent: false }];
  },
  /* критично: HTML не должен кешироваться — иначе после деплоя новой версии
     браузер держит старый HTML, который ссылается на несуществующие чанки
     (старый бандл → падение страницы).
     В PRODUCTION статика _next/static имеет хешированные имена файлов и
     кешируется навсегда (immutable). В DEV имена чанков БЕЗ хешей
     (app/page.js) — immutable-кеширование «на год» навсегда запирает у
     пользователя старый бандл: правки кода не попадают в браузер даже
     после перезапуска сервера. Поэтому в dev — no-store. */
  async headers() {
    const staticCache = process.env.NODE_ENV === "production"
      ? "public, max-age=31536000, immutable"
      : "no-store, must-revalidate";
    return [
      {
        source: "/:path*",
        headers: [{ key: "Cache-Control", value: "no-store, must-revalidate" }, { key: "X-Salabs-Html", value: "fresh" }],
      },
      {
        source: "/_next/static/:path*",
        headers: [{ key: "Cache-Control", value: staticCache }],
      },
    ];
  },
  webpack: (config, { isServer }) => {
    //允许在客户端组件里通过 new Worker(new URL(...)) 使用 Web Worker
    if (!isServer) {
      config.resolve.fallback = { ...config.resolve.fallback, fs: false, path: false };
    }
    return config;
  },
};
export default nextConfig;
