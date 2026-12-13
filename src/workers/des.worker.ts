/* SA Labs — тонкий Web Worker: вся логика в worker-core (DES не блокирует UI) */
import { createEngineHost } from "../lib/sim/worker-core";
import type { UiToWorker, WorkerToUi } from "../lib/protocol";

const host = createEngineHost((m: WorkerToUi) => (self as any).postMessage(m));

self.onmessage = (e: MessageEvent<UiToWorker>) => {
  host.handle(e.data);
};
