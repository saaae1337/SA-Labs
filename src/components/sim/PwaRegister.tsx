/* SA Labs — регистрация service worker + индикатор офлайна */
"use client";
import React, { useEffect, useState } from "react";

export default function PwaRegister() {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    setOffline(!navigator.onLine);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  if (!offline) return null;
  return (
    <div
      style={{
        position: "fixed", top: 10, left: "50%", transform: "translateX(-50%)",
        background: "#1B1F18", border: "1px solid #FFB224", borderLeft: "3px solid #FFB224",
        color: "#FFB224", padding: "6px 16px", fontSize: 12, zIndex: 200,
        fontFamily: "var(--font-mono), monospace", letterSpacing: "0.04em",
      }}
    >
      Офлайн-режим — симуляция продолжает работать из кеша PWA
    </div>
  );
}
