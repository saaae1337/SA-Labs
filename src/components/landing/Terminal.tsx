"use client";

import { useEffect, useState } from "react";

/* SA Labs · Терминал-автодемо — живая сессия CLI в формате вывода
   симулятора: RouterOS 7, Cisco IOS, Linux (Proxmox) и traceroute.
   Команды «набираются» посимвольно, вывод печатается построчно,
   затем сессия очищается и начинается заново. */

type Line =
  | { k: "cmd"; prompt: string; text: string }
  | { k: "out"; text: string; tone?: "dim" | "ok" };

const SCRIPT: Line[] = [
  { k: "cmd", prompt: "[admin@mt-hex] >", text: "/ping 10.10.10.1" },
  { k: "out", text: "  SEQ HOST        SIZE TTL TIME  STATUS", tone: "dim" },
  { k: "out", text: "    0 10.10.10.1    56  64 0.4ms" },
  { k: "out", text: "    1 10.10.10.1    56  64 0.3ms" },
  { k: "out", text: "    sent=2 received=2 packet-loss=0%", tone: "ok" },
  { k: "out", text: "" },
  { k: "cmd", prompt: "sw-core#", text: "ping 10.10.20.1" },
  { k: "out", text: "Type escape sequence to abort.", tone: "dim" },
  { k: "out", text: "Sending 5, 100-byte ICMP Echos to 10.10.20.1, timeout is 2 seconds:", tone: "dim" },
  { k: "out", text: "!!!!!" },
  { k: "out", text: "Success rate is 100 percent (5/5), round-trip min/avg/max = 0.4/0.5/0.9 ms", tone: "ok" },
  { k: "out", text: "" },
  { k: "cmd", prompt: "root@pve-01:~#", text: "qm list" },
  { k: "out", text: "      VMID NAME    STATUS   MEM(MB)  BOOTDISK(GB)", tone: "dim" },
  { k: "out", text: "       101 win11   running     4096           64" },
  { k: "out", text: "       102 web-01  running     1024           16" },
  { k: "out", text: "" },
  { k: "cmd", prompt: "vasya@ws-01:~$", text: "traceroute 10.10.10.1" },
  { k: "out", text: " 1  10.10.20.1 (10.10.20.1)  0.412 ms  0.398 ms", tone: "dim" },
  { k: "out", text: " 2  10.10.10.1 (10.10.10.1)  0.871 ms  0.854 ms", tone: "ok" },
];

export default function Terminal() {
  const [lines, setLines] = useState<Line[]>([]);
  const [typed, setTyped] = useState("");
  const [prompt, setPrompt] = useState("sa-labs");

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setLines(SCRIPT);
      setPrompt("[admin@mt-hex] >");
      return;
    }
    let cancelled = false;
    const sleep = (ms: number) => new Promise<void>((r) => { window.setTimeout(r, ms); });

    (async () => {
      await sleep(700);
      while (!cancelled) {
        setLines([]);
        setTyped("");
        for (const line of SCRIPT) {
          if (cancelled) return;
          if (line.k === "cmd") {
            setPrompt(line.prompt);
            setTyped("");
            for (let i = 1; i <= line.text.length; i++) {
              if (cancelled) return;
              setTyped(line.text.slice(0, i));
              await sleep(13 + Math.random() * 24);
            }
            await sleep(240);
            setLines((prev) => [...prev, line]);
            setTyped("");
          } else {
            await sleep(45 + Math.random() * 75);
            setLines((prev) => [...prev, line]);
          }
        }
        await sleep(4600);
      }
    })();

    return () => { cancelled = true; };
  }, []);

  return (
    <div className="l-term">
      <div className="l-term-bar">
        <span className="l-term-title">lab-01 · сессия ядра — mt-hex / sw-core / pve-01</span>
        <span className="l-term-live"><i className="nl-dot" />live</span>
      </div>
      <div className="l-term-body">
        {lines.map((l, i) =>
          l.k === "cmd" ? (
            <div key={i} className="tl"><span className="tl-p">{l.prompt}</span> {l.text}</div>
          ) : (
            <div key={i} className={`tl tl-out${l.tone === "ok" ? " tl-ok" : l.tone === "dim" ? " tl-dim" : ""}`}>{l.text}</div>
          )
        )}
        <div className="tl">
          <span className="tl-p">{prompt}</span> {typed}<span className="tl-cur" />
        </div>
      </div>
    </div>
  );
}
