import React, { useEffect, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
let snapshot = window.__artifactInit;
const listeners = new Set(),
  pending = new Map(),
  assets = new Map();
let seq = 0;
function emit(next) {
  if (next.revision !== undefined && next.revision < snapshot.revision) return;
  snapshot = { ...snapshot, ...next };
  for (const fn of listeners) fn();
}
function rpc(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error("Request timed out. Refresh state before retrying."));
    }, 20000);
    pending.set(id, { resolve, reject, timer });
    parent.postMessage({ channel: "artifact", id, method, params }, "*");
  });
}
window.addEventListener("message", (event) => {
  if (event.source !== parent || event.data?.channel !== "artifact-host")
    return;
  const msg = event.data;
  if (msg.type === "snapshot") {
    emit(msg.snapshot);
    return;
  }
  const p = pending.get(msg.id);
  if (!p) return;
  clearTimeout(p.timer);
  pending.delete(msg.id);
  if (msg.error)
    p.reject(Object.assign(new Error(msg.error), { status: msg.status }));
  else p.resolve(msg.result);
});
const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
let queue = Promise.resolve();
export function useArtifact() {
  const value = useSyncExternalStore(subscribe, () => snapshot);
  return { ...value, action, refresh };
}
export function action(name, input = {}, base = {}) {
  // Queue rapid clicks against the last acknowledgement. Draft editors can pin their base.
  const task = queue.then(async () => {
    const result = await rpc("action", {
      action: name,
      input,
      expected_revision: base.expected_revision ?? snapshot.revision,
      expected_version: base.expected_version ?? snapshot.version,
      request_id: crypto.randomUUID(),
    });
    if (result.revision >= snapshot.revision) emit(result);
    return result.state;
  });
  queue = task.catch(() => {});
  return task;
}
export async function refresh() {
  const next = await rpc("refresh");
  emit(next);
  return snapshot;
}
export function useQueryParam(key, fallback = "") {
  const value = useSyncExternalStore(subscribe, () =>
    Object.hasOwn(snapshot.query || {}, key) ? snapshot.query[key] : fallback,
  );
  return [
    value,
    async (value) => {
      const query = await rpc("navigate", {
        key,
        value: value === null ? null : String(value),
      });
      emit({ query });
    },
  ];
}
export function useAsset(id) {
  const [url, setUrl] = useState(assets.get(id) || null);
  useEffect(() => {
    let active = true;
    setUrl(assets.get(id) || null);
    if (id && !assets.has(id))
      rpc("asset", { id })
        .then(({ bytes, mime }) => {
          if (!assets.has(id))
            assets.set(
              id,
              URL.createObjectURL(new Blob([bytes], { type: mime })),
            );
          if (active) setUrl(assets.get(id));
        })
        .catch((error) => {
          console.error("Asset failed", error);
        });
    return () => {
      active = false;
    };
  }, [id]);
  return url;
}
class Boundary extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    window.__artifactReportError?.(error, {
      fatal: true,
      componentStack: info.componentStack?.slice(0, 4000),
    });
  }
  render() {
    return this.state.error ? (
      <div role="alert" style={{ padding: 24, fontFamily: "system-ui" }}>
        Artifact error: {this.state.error.message}
      </div>
    ) : (
      this.props.children
    );
  }
}
export function mount(App) {
  createRoot(document.getElementById("root")).render(
    <Boundary>
      <App />
    </Boundary>,
  );
}
