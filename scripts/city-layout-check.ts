/* Проверка новой раскладки города: слоты, длины кабелей, новые устройства */
import { LAB_CITY } from "../src/lib/sim/labs";
import { Engine } from "../src/lib/sim/engine";
import { deepClone } from "../src/lib/sim/core";
import { Host } from "../src/lib/sim/devices/host";

let bad = 0;

/* 1. все ли узлы разложены по слотам сетки своей площадки */
const SITES_BY_ID = new Map((LAB_CITY.sites || []).map((s) => [s.id, s]));
for (const n of LAB_CITY.nodes) {
  const site = SITES_BY_ID.get(n.config.site || "");
  if (!site) continue;
  const ex = site.x + 36 + (n.position.x - site.x - 36) % 122;
  const dy = n.position.y - (site.y + 56);
  const inGrid = n.position.x >= site.x + 36
    && n.position.y >= site.y + 56
    && (n.position.x - site.x - 36) % 122 === 0
    && dy % 124 === 0;
  if (!inGrid) {
    console.log(`НЕ В СЛОТЕ: ${n.id} @ ${n.position.x},${n.position.y} (площадка ${site.id} @ ${site.x},${site.y})`);
    bad++;
  }
  void ex;
}

/* 2. пересечение прямоугольников площадок (formala канваса) */
const sites = LAB_CITY.sites || [];
const rects = sites.map((s) => {
  const members = LAB_CITY.nodes.filter((n) => n.config.site === s.id);
  const cols = Math.min(3, Math.max(1, members.length));
  const rows = Math.max(1, Math.ceil(members.length / cols));
  return { id: s.id, x: s.x, y: s.y, w: Math.max(252, 36 + cols * 122), h: Math.max(176, 86 + rows * 124) };
});
for (let i = 0; i < rects.length; i++) {
  for (let j = i + 1; j < rects.length; j++) {
    const a = rects[i], b = rects[j];
    const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (ox > 0 && oy > 0) { console.log(`ЗОНЫ ПЕРЕСЕКАЮТСЯ: ${a.id} × ${b.id} (${ox}×${oy})`); bad++; }
  }
}

/* 3. натянутые кабели: нужно больше, чем проложено (порог канваса 1.04) */
const pos = new Map(LAB_CITY.nodes.map((n) => [n.id, n.position]));
for (const l of LAB_CITY.links) {
  const a = pos.get(l.from.split(":")[0]), b = pos.get(l.to.split(":")[0]);
  if (!a || !b) continue;
  const need = Math.hypot(b.x - a.x, b.y - a.y) / 12;
  if (need > (l.length || 0) * 1.04) { console.log(`НАТЯНУТ: ${l.id} ${l.from}→${l.to}: нужно ${need.toFixed(1)} м, проложено ${l.length} м`); bad++; }
}

/* 4. новые устройства: DHCP, Wi-Fi, камеры */
const e = new Engine(deepClone(LAB_CITY));
e.fastForward(4000);
const ipOf = (id: string) => {
  const d = e.nodes.get(id) as Host;
  for (const p of d.portList()) { const ip = (p as any).ip; if (ip) return ip; }
  return "";
};
const checks: Array<[string, boolean, string]> = [
  ["pc-12c получил DHCP 192.168.13.x", /^192\.168\.13\.\d+$/.test(ipOf("pc-12c")), ipOf("pc-12c")],
  ["ph-12c получил DHCP 192.168.13.x", /^192\.168\.13\.\d+$/.test(ipOf("ph-12c")), ipOf("ph-12c")],
  ["lt-dc адрес 10.10.0.40", ipOf("lt-dc") === "10.10.0.40", ipOf("lt-dc")],
  ["cam-dc адрес 10.10.0.50", ipOf("cam-dc") === "10.10.0.50", ipOf("cam-dc")],
  ["cam-pop адрес 10.30.0.60", ipOf("cam-pop") === "10.30.0.60", ipOf("cam-pop")],
  ["nas-o2 адрес 172.16.40.40", ipOf("nas-o2") === "172.16.40.40", ipOf("nas-o2")],
  ["cam-31 адрес 192.168.31.30", ipOf("cam-31") === "192.168.31.30", ipOf("cam-31")],
  ["cam-32 адрес 192.168.32.20", ipOf("cam-32") === "192.168.32.20", ipOf("cam-32")],
  ["pc-12c → 8.8.8.8 (NAT квартиры 88)", e.simPing("pc-12c", "8.8.8.8", 3).received >= 2, ""],
  ["ph-12c → 8.8.8.8", e.simPing("ph-12c", "8.8.8.8", 3).received >= 2, ""],
  ["lt-dc → камера ДЦ 10.10.0.50", e.simPing("lt-dc", "10.10.0.50", 3).received === 3, ""],
  ["lt-dc → камера POP 10.30.0.60 через город", e.simPing("lt-dc", "10.30.0.60", 3).received === 3, ""],
  ["pc-31 → cam-31 (двор)", e.simPing("pc-31", "192.168.31.30", 3).received === 3, ""],
  ["pc-32 → cam-32 (подъезд)", e.simPing("pc-32", "192.168.32.20", 3).received === 3, ""],
  ["pc-o1-4 → srv-o1 (юристы)", e.simPing("pc-o1-4", "172.16.10.5", 3).received === 3, ""],
];
/* Wi-Fi lt-22 → ap-22 */
const ap22 = e.nodes.get("ap-22") as any;
const lt22 = e.nodes.get("lt-22") as Host;
const r22wifi = (e as any).wifiAssociate("lt-22", ap22.id, "volkov2024");
e.fastForward(4000);
checks.push(["lt-22 в Wi-Fi Volkov-Net (wlan0)", !!lt22.portList().find((p) => p.name === "wlan0" && p.operUp), JSON.stringify(r22wifi)]);
checks.push(["lt-22 → 8.8.8.8 по воздуху", e.simPing("lt-22", "8.8.8.8", 3).received >= 2, ""]);

for (const [name, okv, extra] of checks) {
  if (!okv) bad++;
  console.log(`${okv ? "PASS" : "FAIL"}  ${name}${extra && !okv ? ` (${extra})` : ""}`);
}
console.log(`\nУзлов: ${LAB_CITY.nodes.length}, связей: ${LAB_CITY.links.length}`);
console.log(bad === 0 ? "ВСЁ ЧИСТО" : `ПРОБЛЕМ: ${bad}`);
process.exit(bad === 0 ? 0 : 1);
