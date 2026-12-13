/* SA Labs — шина терминалов: поток вывода CLI в xterm без ререндеров React */

type OutFn = (text: string, nl: boolean) => void;
type ClearFn = () => void;

const listeners = new Map<string, Set<OutFn>>();
const clearListeners = new Map<string, Set<ClearFn>>();

export const terminalBus = {
  on(nodeId: string, fn: OutFn): () => void {
    let set = listeners.get(nodeId);
    if (!set) { set = new Set(); listeners.set(nodeId, set); }
    set.add(fn);
    return () => set!.delete(fn);
  },
  emit(nodeId: string, text: string, nl: boolean): void {
    listeners.get(nodeId)?.forEach((fn) => fn(text, nl));
  },
  onClear(nodeId: string, fn: ClearFn): () => void {
    let set = clearListeners.get(nodeId);
    if (!set) { set = new Set(); clearListeners.set(nodeId, set); }
    set.add(fn);
    return () => set!.delete(fn);
  },
  emitClear(nodeId: string): void {
    clearListeners.get(nodeId)?.forEach((fn) => fn());
  },
};
