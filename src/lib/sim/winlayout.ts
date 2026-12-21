/* SA Labs — раскладка плавающих окон симулятора.
   Проблема, которую решает модуль: окна устройств/терминалов/веб-интерфейсов
   открывались в левом верхнем углу — поверх палитры устройств, друг друга и
   HUD режимов, а при перетаскивании могли уехать за край экрана так, что
   заголовок становился недоступен.

   Здесь:
   • safeBounds()     — «безопасная зона»: вьюпорт минус тулбар, HUD режимов,
                        сайдбар слева и правая панель справа (по фактической
                        геометрии DOM, чтобы не дублировать логику состояния).
   • occupiedWins()   — прямоугольники уже открытых окон (любого типа).
   • suggestWinPos()  — каскадная позиция для нового окна, которая не наезжает
                        на существующие окна; если мест нет — плотный каскад.
   • clampWinRect()   — удержание окна в пределах экрана: заголовок всегда
                        достижим, минимум 140×34 px окна всегда видны.
*/

export interface WinRect { x: number; y: number; w: number; h: number }

/** высота верхнего хрома: тулбар (50) + HUD режимов (49) + воздух */
const CHROME_TOP = 104;
/** отступ от краёв зон */
const MARGIN = 10;

const isClient = typeof window !== "undefined" && typeof document !== "undefined";

/** безопасная зона для окон: между сайдбаром и правой панелью, под HUD */
export function safeBounds(): { left: number; top: number; right: number; bottom: number } {
  if (!isClient) return { left: 16, top: CHROME_TOP, right: 1024, bottom: 700 };
  const vw = window.innerWidth, vh = window.innerHeight;
  let left = MARGIN + 2;
  let right = vw - MARGIN - 2;
  // сайдбар (полный или рельса) — окно не должно его перекрывать при открытии;
  // +52px — колонка кнопок зума/вписать в левом верхнем углу канваса
  const sb = document.querySelector(".sim-main > .sidebar, .sim-main > .rail");
  if (sb) {
    const r = sb.getBoundingClientRect();
    if (r.width > 0) left = Math.max(left, Math.min(r.right + MARGIN + 52, vw * 0.5));
  } else {
    left = Math.max(left, MARGIN + 52);
  }
  // правая панель (если не свёрнута)
  const rp = document.querySelector(".sim-main > .right-panel");
  if (rp) {
    const r = rp.getBoundingClientRect();
    if (r.width > 0) right = Math.min(right, Math.max(r.left - MARGIN, vw * 0.35));
  }
  const top = Math.min(CHROME_TOP, Math.max(60, vh * 0.14));
  return { left, top, right: Math.max(right, left + 220), bottom: Math.max(vh - 8, top + 160) };
}

/** прямоугольники открытых окон (все типы — по DOM, включая локальные состояния).
 *  Сюда же попадают видимые панели канваса (маршруты/трафик/карта/легенды)
 *  и зарезервированная зона уведомлений — новые окна не должны наезжать
 *  на активные инструменты и тосты. */
export function occupiedWins(): WinRect[] {
  if (!isClient) return [];
  const out: WinRect[] = [];
  document.querySelectorAll<HTMLElement>(
    ".dw:not(.max), .term-win:not(.max), .webwin, .rdp, .labjson, .trace-win, " +
    ".canvas-path-panel, .traffic-panel, .geo-panel, .phys-legend:not(.closed), .toast-stack",
  ).forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width > 8 && r.height > 8) out.push({ x: r.left, y: r.top, w: r.width, h: r.height });
  });
  return out;
}

/** зарезервированная зона уведомлений (правый верхний угол канваса) —
 *  учитывается при «расселении» окон после ресайза */
export function toastZone(): WinBox | null {
  if (!isClient) return null;
  const el = document.querySelector(".toast-stack");
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width < 8 || r.height < 8) return null;
  return { key: "_toasts", x: r.left, y: r.top, w: r.width, h: r.height, z: 9999 };
}

/** на сколько пикселей сдвинуть панель вниз, чтобы не попасть под окна.
 *  Вызывается при входе в режим: панели инструментов не должны прятаться
 *  за уже открытыми окнами устройств/терминалов. */
export function dodgeTop(defaultTop: number, x0: number, x1: number, estH: number, maxTop: number): number {
  if (!isClient) return defaultTop;
  let top = defaultTop;
  for (const o of occupiedWins()) {
    if (o.x < x1 && o.x + o.w > x0 && o.y < top + estH && o.y + o.h > top) {
      top = Math.max(top, o.y + o.h + 10);
    }
  }
  return Math.min(top, Math.max(defaultTop, maxTop));
}

const intersects = (a: WinRect, b: WinRect, pad = 6) =>
  a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;

/** поиск свободной позиции сеткой по зоне — общая для открытия окон
 *  и для «расселения» при ресайзе; ряды добираются до самого низа зоны */
function scanFree(w: number, h: number, occ: WinRect[], b: { left: number; top: number; right: number; bottom: number }): { x: number; y: number } | null {
  const stepX = 56, stepY = 44;
  const maxX = Math.max(b.left, b.right - w);
  const maxY = Math.max(b.top, b.bottom - h);
  const cols = 14;
  const rows = Math.min(26, Math.max(2, Math.ceil((maxY - b.top) / stepY) + 1));
  for (let i = 0; i < cols * rows; i++) {
    const x = Math.min(b.left + 4 + (i % cols) * stepX, maxX);
    const y = Math.min(b.top + 4 + Math.floor(i / cols) * stepY, maxY);
    if (!occ.some((o) => intersects({ x, y, w, h }, o))) return { x: Math.round(x), y: Math.round(y) };
  }
  return null;
}

/**
 * Позиция для нового окна: каскад из левого верхнего угла безопасной зоны,
 * пропускающий позиции, пересекающиеся с уже открытыми окнами.
 */
export function suggestWinPos(w: number, h: number): { x: number; y: number } {
  const b = safeBounds();
  const occ = occupiedWins();
  const spot = scanFree(w, h, occ, b);
  if (spot) return spot;
  // свободных мест нет (канвас плотно занят) — открываем «как настоящий ОС»:
  // поверх существующих, но в точке с МИНИМАЛЬНЫМ суммарным перекрытием,
  // чтобы закрыть как можно меньше чужой площади и заголовков.
  const stepX = 56, stepY = 44;
  const maxX = Math.max(b.left, b.right - w);
  const maxY = Math.max(b.top, b.bottom - h);
  const cols = 14;
  const rows = Math.min(26, Math.max(2, Math.ceil((maxY - b.top) / stepY) + 1));
  const TITLE = 36; // полоса заголовка чужого окна: её прятать нельзя — ×3 к весу
  let best: { x: number; y: number; area: number } | null = null;
  for (let i = 0; i < cols * rows; i++) {
    const x = Math.min(b.left + 4 + (i % cols) * stepX, maxX);
    const y = Math.min(b.top + 4 + Math.floor(i / cols) * stepY, maxY);
    let area = 0;
    for (const o of occ) {
      const ix = Math.max(0, Math.min(x + w, o.x + o.w) - Math.max(x, o.x));
      const iy = Math.max(0, Math.min(y + h, o.y + o.h) - Math.max(y, o.y));
      area += ix * iy;
      const ty = Math.max(0, Math.min(y + h, o.y + Math.min(TITLE, o.h)) - Math.max(y, o.y));
      if (ix > 0 && ty > 0) area += ix * ty * 2; // штраф за закрытый заголовок
    }
    // при равном перекрытии предпочитаем позицию ближе к началу каскада
    if (!best || area < best.area - 0.5) best = { x, y, area };
  }
  if (best) return { x: Math.round(best.x), y: Math.round(best.y) };
  // совсем нет вариантов (зона меньше окна) — плотный каскад у правого края
  const x = Math.max(b.left, Math.min(maxX - 12 + (occ.length % 4) * 16, maxX));
  const y = Math.max(b.top, Math.min(maxY - 10 + (occ.length % 4) * 14, maxY));
  return { x: Math.round(x), y: Math.round(y) };
}

/** удержание окна внутри «рабочего стола» (канвас между панелями):
 *  заголовок всегда достижим, окно не теряется за краем и не наезжает
 *  на палитру/правую панель. Слишком широкие окна прижимаем к левому
 *  краю зоны — заголовок и кнопка закрытия остаются доступны. */
export function clampWinRect(x: number, y: number, w: number, h: number): { x: number; y: number } {
  if (!isClient) return { x, y };
  const b = safeBounds();
  const safeW = b.right - b.left;
  const safeH = b.bottom - b.top;
  let cx: number, cy: number;
  if (w <= safeW) {
    cx = Math.min(Math.max(x, b.left), b.right - w);
  } else {
    // шире зоны — прижимаем влево, чтобы кнопка закрытия не ушла за панель
    cx = Math.min(Math.max(x, b.left), Math.max(b.left, window.innerWidth - w - MARGIN));
  }
  if (h <= safeH) {
    cy = Math.min(Math.max(y, b.top), b.bottom - h);
  } else {
    cy = b.top;
  }
  return { x: Math.round(cx), y: Math.round(cy) };
}

/** ширина безопасной зоны — для подгонки размера крупных окон */
export function safeWidth(): number {
  if (!isClient) return 760;
  const b = safeBounds();
  return Math.max(320, b.right - b.left);
}

export interface WinBox { key: string; x: number; y: number; w: number; h: number; z?: number }

/**
 * «Расселение» окон после изменения размера экрана: каждое окно сначала
 * возвращается в безопасную зону, затем разводится с соседями — вниз или
 * вправо, но только в позицию, свободную от ВСЕХ уже размещённых окон.
 * Если места честно не хватает — окна выстраиваются каскадом со смещением
 * 26×44. Каскад выдаётся в порядке возрастания z: окно с большим z (которое
 * рисуется поверх) получает более глубокий сдвиг — так полоса заголовка
 * каждого окна остаётся видимой, ведь закрывать его может только окно
 * с меньшим z, которое само рисуется ниже.
 */
export function settleWindows(wins: WinBox[]): WinBox[] {
  const sorted = [...wins].sort((a, b) => a.y - b.y || a.x - b.x);
  const out: WinBox[] = [];
  const hitsAny = (p: { x: number; y: number }, w: number, h: number) =>
    out.some((q) => p.x < q.x + q.w + 6 && p.x + w + 6 > q.x && p.y < q.y + q.h + 6 && p.y + h + 6 > q.y);
  const failed: WinBox[] = [];
  for (const b of sorted) {
    let pos = clampWinRect(b.x, b.y, b.w, b.h);
    if (hitsAny(pos, b.w, b.h)) {
      // попытка 1: целиком под конфликтными окнами
      const conflicts = out.filter((q) => pos.x < q.x + q.w + 6 && pos.x + b.w + 6 > q.x && pos.y < q.y + q.h + 6 && pos.y + b.h + 6 > q.y);
      const lowest = conflicts.reduce((m, q) => Math.max(m, q.y + q.h), 0);
      const down = clampWinRect(pos.x, lowest + 8, b.w, b.h);
      // попытка 2: правее самого правого конфликта
      const rightest = conflicts.reduce((m, q) => Math.max(m, q.x + q.w), 0);
      const right = clampWinRect(rightest + 8, pos.y, b.w, b.h);
      // попытка 3: свободная позиция где угодно в безопасной зоне
      const spot = scanFree(b.w, b.h, out, safeBounds());
      if (!hitsAny(down, b.w, b.h)) pos = down;
      else if (!hitsAny(right, b.w, b.h)) pos = right;
      else if (spot) pos = spot;
      else { failed.push(b); continue; }
    }
    out.push({ ...b, x: pos.x, y: pos.y });
  }
  if (failed.length) {
    // каскад: от последнего размещённого окна, в порядке возрастания z;
    // окно с z ниже якоря стараемся поставить целиком ПОД ним — иначе его
    // заголовок окажется под окном, которое рисуется поверх
    const anchor: WinBox = out[out.length - 1] || { key: "_anchor", x: safeBounds().left + 4, y: safeBounds().top + 4, w: 0, h: 0 };
    const byZ = [...failed].sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
    byZ.forEach((b, i) => {
      let pos: { x: number; y: number };
      if ((b.z ?? 0) < (anchor.z ?? Number.MAX_SAFE_INTEGER)) {
        const below = clampWinRect(anchor.x, anchor.y + anchor.h + 8, b.w, b.h);
        pos = !hitsAny(below, b.w, b.h) ? below : clampWinRect(anchor.x + 26 * (i + 1), anchor.y + 44 * (i + 1), b.w, b.h);
      } else {
        pos = clampWinRect(anchor.x + 26 * (i + 1), anchor.y + 44 * (i + 1), b.w, b.h);
      }
      out.push({ ...b, x: pos.x, y: pos.y });
    });
  }
  return out;
}
