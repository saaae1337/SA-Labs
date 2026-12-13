import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  reactStrictMode: false,
  webpack: (config, { isServer }) => {
    //允许在客户端组件里通过 new Worker(new URL(...)) 使用 Web Worker
    if (!isServer) {
      config.resolve.fallback = { ...config.resolve.fallback, fs: false, path: false };
    }
    return config;
  },
};
export default nextConfig;
