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
  /* Стратегия кеша.
     HTML: раньше был no-store на всё — каждый визит ходил в сеть за HTML и
     ждал SSR. Теперь в production короткое свежее окно (60 с) +
     stale-while-revalidate: повторные переходы мгновенны, после деплоя
     устаревший HTML живёт максимум 60 секунд — окно с «чужими» чанками
     ограничено, а Next сам перевалидирует страницу по ETag (304).
     В DEV HTML — no-store, статики _next/static — тоже: имена чанков без
     хешей, immutable-кеш «запирал» старый бандл навсегда.
     sw.js — no-cache, чтобы браузер сразу видел обновление service worker. */
  async headers() {
    const isProd = process.env.NODE_ENV === "production";
    const htmlCache = isProd
      ? "public, max-age=60, stale-while-revalidate=86400"
      : "no-store, must-revalidate";
    const staticCache = isProd
      ? "public, max-age=31536000, immutable"
      : "no-store, must-revalidate";
    return [
      {
        source: "/:path*",
        headers: [{ key: "Cache-Control", value: htmlCache }, { key: "X-Salabs-Html", value: "fresh" }],
      },
      {
        source: "/_next/static/:path*",
        headers: [{ key: "Cache-Control", value: staticCache }],
      },
      {
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache" }],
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
