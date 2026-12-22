// The panels open over the page (./useModalLayer.ts), and the browser history
// that lets the phone's Back button close them one at a time (docs/spec.md §3.3).
//
// Each open panel has one history step of its own, at the page's own address,
// marked with how many panels are open there. Back lands on a step with fewer,
// so the top panel closes. A panel closed any other way takes its step back.

/** How to close each open panel, bottom first. */
let layers: readonly (() => void)[] = [];
const listeners = new Set<() => void>();
/** Between asking the browser to go back and it getting there. */
let travelling = false;

function setLayers(next: readonly (() => void)[]) {
  layers = next;
  for (const listener of [...listeners]) listener();
}

const depth = (): number => (window.history.state as { layers?: number } | null)?.layers ?? 0;

/**
 * Give history one step per open panel. Also clears a step with no panel, left
 * by a reload or reached with Forward. Waits out a trip in progress, or the
 * trip would undo a step added during it.
 */
function settle() {
  if (travelling) return;
  const extra = depth() - layers.length;
  if (extra > 0) {
    travelling = true;
    window.history.go(-extra);
  }
  // The router's own state is kept, so to it every step is the same page, at the same scroll position.
  for (let n = depth() + 1; n <= layers.length; n++) window.history.pushState({ ...window.history.state, layers: n }, "");
}

function onPopState() {
  if (travelling) travelling = false;
  else {
    const closing = layers.slice(depth());
    if (closing.length > 0) setLayers(layers.slice(0, depth()));
    for (const close of closing.reverse()) close();
  }
  settle();
}

/** Match history to the open panels, once everything closing or opening in this tick has. Save closes two at once, and the browser drops all but the last of several trips. */
export function settleLayers() {
  // Adding the same listener again does nothing.
  window.addEventListener("popstate", onPopState);
  queueMicrotask(settle);
}

/** Count a panel as open. Returns how to say it has closed. */
export function openLayer(close: () => void): () => void {
  setLayers([...layers, close]);
  settleLayers();
  return () => {
    if (!layers.includes(close)) return;
    setLayers(layers.filter((layer) => layer !== close));
    settleLayers();
  };
}

export function subscribeLayers(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Questions open over the page (./ConfirmModal.tsx). They hold toasts back like a panel, but have no history step. */
let questions = 0;

/** Hold toasts back until the returned function is called, once. */
export function holdToasts(): () => void {
  const change = (by: number) => {
    questions += by;
    for (const listener of [...listeners]) listener();
  };
  change(1);
  return () => change(-1);
}

export const toastsHeld = (): boolean => layers.length > 0 || questions > 0;
