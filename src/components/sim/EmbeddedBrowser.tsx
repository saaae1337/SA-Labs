/* SA Labs — встроенный браузер (Edge внутри Windows-десктопа):
   адресная строка + честный резолв через топологию симуляции.
   Из Windows теперь можно дойти до веб-интерфейса Proxmox/роутера/NAS —
   «поднять виртуалку для серверной» прямо с рабочей станции. */
"use client";
import { useEffect, useRef, useState } from "react";
import { requestTables, useSim } from "@/lib/store";
import type { NodeTables } from "@/lib/protocol";
import { DevicePage, serviceOnPort } from "./WebWindow";

type PageState =
  | { url: string; nodeId?: string; port?: number; https?: boolean; err?: { title: string; why: string } }
  | null;

export default function EmbeddedBrowser({ startUrl }: { startUrl?: string }) {
  const nodes = useSim((s) => s.nodes);
  const clock = useSim((s) => s.clock);
  const [addr, setAddr] = useState(startUrl || "");
  const [page, setPage] = useState<PageState>(null);
  const [tables, setTables] = useState<NodeTables | null>(null);
  const [hist, setHist] = useState<string[]>([]);
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;

  useEffect(() => {
    if (startUrl) navigate(startUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!page?.nodeId) { setTables(null); return; }
    const id = page.nodeId;
    const refresh = () => requestTables(id, (t) => setTables(t));
    refresh();
    const iv = setInterval(refresh, 2000);
    return () => clearInterval(iv);
  }, [page?.nodeId]);

  const navigate = (raw: string) => {
    let url = raw.trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) url = `http://${url}`;
    let host = url.replace(/^https?:\/\//i, "").split("/")[0].split("?")[0];
    const https = /^https:/i.test(url);
    let port = https ? 443 : 80;
    const m = /^(.+):(\d+)$/.exec(host);
    if (m) { host = m[1]; port = parseInt(m[2], 10); }

    const target = nodesRef.current.find((n) => n.ports.some((p) => p.ip === host) || n.hostname === host);
    if (!target) {
      setPage({ url, err: { title: "Не удаётся найти сайт", why: `DNS_PROBE_FINISHED_NXDOMAIN — узел «${host}» не существует в этой сети. Проверьте адрес: это должен быть IP или hostname устройства SA Labs.` } });
      return;
    }
    if (!target.powered) {
      setPage({ url, err: { title: "Сайт недоступен", why: `ERR_CONNECTION_TIMED_OUT — устройство «${host}» обесточено, кадры никто не отвечает.` } });
      return;
    }
    if (target.osState !== undefined && target.osState !== "ready") {
      setPage({ url, err: { title: "Сайт недоступен", why: `ERR_ADDRESS_UNREACHABLE — на «${host}» ${target.osState === "installing" ? "идёт установка ОС" : "ОС не установлена"}, сетевого стека нет.` } });
      return;
    }
    if (https && target.type !== "proxmox") {
      setPage({ url, err: { title: "Сайт недоступен", why: `SSL_PROTOCOL_ERROR — HTTPS не настроен на «${host}» (в SA Labs HTTPS только у Proxmox :8006).` } });
      return;
    }
    const svc = serviceOnPort(target, port);
    if (!svc.ok) {
      setPage({ url, err: { title: "Не удаётся получить доступ к сайту", why: `ERR_CONNECTION_REFUSED — ${host}:${port}: ${svc.why || "порт закрыт"}.` } });
      return;
    }
    setHist((h) => [...h.slice(-9), url]);
    setAddr(url);
    setPage({ url, nodeId: target.id, port, https });
  };

  const targetNode = page?.nodeId ? nodes.find((n) => n.id === page.nodeId) : undefined;

  return (
    <div className="wd-edge wd-edge-real">
      <div className="wd-edge-bar">
        <button className="wd-wbtn" title="Назад" onClick={() => { const h = [...hist]; const prev = h.pop(); if (prev) { setHist(h); navigate(prev); } else { setPage(null); setAddr(""); } }}>←</button>
        <span className="wd-edge-nav">⟳</span>
        <input
          className="wd-edge-url-input"
          value={addr}
          placeholder="Введите адрес: 192.168.1.10 · pve-01:8006 · nas:5000"
          spellCheck={false}
          onChange={(e) => setAddr(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") navigate(addr); }}
        />
        <button className="wd-wbtn" title="Открыть" onClick={() => navigate(addr)}>→</button>
      </div>
      <div className="wd-edge-page">
        {page?.err && (
          <>
            <h1>{page.err.title}</h1>
            <p>{page.err.why}</p>
            <p className="dim">Подсказки: веб-морда Proxmox — <code>https://&lt;ip-гипервизора&gt;:8006</code>; NAS — <code>:5000</code>; принтер/камера/роутер — порт 80.</p>
          </>
        )}
        {!page && (
          <>
            <h1>Новая вкладка</h1>
            <p>Введите адрес устройства сети SA Labs в адресную строку — и его веб-интерфейс откроется прямо здесь.</p>
            <p className="dim">Например: <code>{startUrl || "http://10.0.0.1"}</code> — страница этого сервера, или <code>https://192.168.1.5:8006</code> — панель Proxmox (там можно создать ВМ для серверной).</p>
          </>
        )}
        {page?.nodeId && targetNode && (
          <DevicePage node={targetNode} tables={tables} url={page.url} simClock={clock} />
        )}
      </div>
    </div>
  );
}
