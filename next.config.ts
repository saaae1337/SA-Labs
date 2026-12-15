import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  reactStrictMode: false,
  /* критично: HTML не должен кешироваться — иначе после деплоя новой версии
     браузер держит старый HTML, который ссылается на несуществующие чанки
     (старый бандл → падение страницы). Статика _next/static хеширована и
     может кешироваться навсегда. */
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [{ key: "Cache-Control", value: "no-store, must-revalidate" }, { key: "X-Salabs-Html", value: "fresh" }],
      },
      {
        source: "/_next/static/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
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
