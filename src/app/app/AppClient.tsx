"use client";
import NextDynamic from "next/dynamic";

/* Симулятор — чисто клиентский (Web Worker, xterm, IndexedDB) */
const Simulator = NextDynamic(() => import("@/components/sim/Simulator"), {
  ssr: false,
  loading: () => (
    <div
      style={{
        display: "flex", alignItems: "center", justifyContent: "center", height: "100vh",
        color: "#6F7480", fontFamily: "var(--font-mono), monospace",
        fontSize: 12, letterSpacing: "0.14em", textTransform: "uppercase",
        background: "#F3F5FA",
      }}
    >
      Инициализация SA Labs…
    </div>
  ),
});

export default function SimulatorClient() {
  return <Simulator />;
}
