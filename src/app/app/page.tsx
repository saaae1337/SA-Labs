"use client";
import dynamic from "next/dynamic";

const Simulator = dynamic(() => import("@/components/sim/Simulator"), {
  ssr: false,
  loading: () => (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100vh", color: "#94a3b8", fontFamily: "monospace" }}>
      Инициализация SA Labs…
    </div>
  ),
});

export default function SimulatorPage() {
  return <Simulator />;
}
