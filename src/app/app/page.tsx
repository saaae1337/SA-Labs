"use client";
import dynamic from "next/dynamic";

const Simulator = dynamic(() => import("@/components/sim/Simulator"), {
  ssr: false,
  loading: () => (
    <div
      style={{
        display: "flex", alignItems: "center", justifyContent: "center", height: "100vh",
        color: "#6E7363", fontFamily: "var(--font-mono), monospace",
        fontSize: 12, letterSpacing: "0.14em", textTransform: "uppercase",
        background: "#101210",
      }}
    >
      Инициализация SA Labs…
    </div>
  ),
});

export default function SimulatorPage() {
  return <Simulator />;
}
