// This document is served with CSP sandbox allow-scripts and embedded with the same sandbox.
// It has an opaque origin: it cannot read the host DOM, cookies, or another artifact.
// WebRTC is a separate network capability from fetch/WebSocket. The response CSP
// blocks it; remove constructors too for engines without that newer CSP directive.
for (const name of [
  "RTCPeerConnection",
  "webkitRTCPeerConnection",
  "mozRTCPeerConnection",
  "RTCIceTransport",
]) {
  Object.defineProperty(globalThis, name, {
    value: undefined,
    writable: false,
    configurable: false,
  });
}
if (matchMedia("(prefers-color-scheme: dark)").matches)
  document.documentElement.classList.add("dark");
// Capture diagnostics before evaluating the bundle, including older artifacts.
// This channel carries text only; it grants no additional host capabilities.
(() => {
  let count = 0,
    resetAt = Date.now();
  const stringify = JSON.stringify;
  const sensitive =
    /password|secret|token|authorization|cookie|access.?code|api.?key/i;
  function format(value) {
    try {
      if (value instanceof Error) return `${value.name}: ${value.message}`;
      if (typeof value === "string") return value.slice(0, 1000);
      const seen = new WeakSet();
      return (
        stringify(value, (key, item) => {
          if (sensitive.test(key)) return "[redacted]";
          if (typeof item === "object" && item !== null) {
            if (seen.has(item)) return "[circular]";
            seen.add(item);
          }
          return typeof item === "bigint" ? String(item) : item;
        }) ?? String(value)
      ).slice(0, 1000);
    } catch {
      return "[unserializable]";
    }
  }
  function send(params) {
    if (Date.now() - resetAt > 5000) {
      count = 0;
      resetAt = Date.now();
    }
    if (++count > 100) return;
    parent.postMessage(
      { channel: "artifact", method: "diagnostic", params },
      "*",
    );
  }
  function exception(error, extra = {}) {
    let message = "Unknown artifact error",
      stack = "";
    try {
      message = format(error);
      stack =
        typeof error?.stack === "string" ? error.stack.slice(0, 4000) : "";
    } catch {}
    send({ kind: "exception", message, stack, fatal: false, ...extra });
  }
  Object.defineProperty(window, "__artifactReportError", { value: exception });
  for (const level of ["debug", "log", "info", "warn", "error"]) {
    const original = console[level].bind(console);
    console[level] = (...args) => {
      original(...args);
      send({
        kind: "log",
        level,
        message: args.slice(0, 10).map(format).join(" ").slice(0, 1000),
      });
      // Older SDK error boundaries report through React's console handler.
      if (level === "error" && args[0] instanceof Error) exception(args[0]);
    };
  }
  window.addEventListener("error", (event) => {
    if (event.error || event.message)
      exception(event.error || event.message, {
        fatal: !document.getElementById("root")?.childElementCount,
      });
  });
  window.addEventListener("unhandledrejection", (event) =>
    exception(event.reason),
  );
})();
window.addEventListener("message", function init(event) {
  if (event.source !== parent || event.data?.channel !== "artifact-init")
    return;
  clearInterval(announceReady);
  window.removeEventListener("message", init);
  const { snapshot, bundle, css } = event.data;
  window.__artifactInit = snapshot;
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);
  const script = document.createElement("script");
  script.textContent = bundle;
  document.body.append(script);
});
// The frame can finish loading before React installs the host listener.
const ready = () => parent.postMessage({ channel: "artifact", method: "ready" }, "*");
const announceReady = setInterval(ready, 250);
ready();
