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

// The parent owns comment text and authorization. The frame only identifies
// elements and measures their position in its own viewport.
(() => {
  let picking = false;
  let keyboardTarget = null;
  let anchors = [];
  let previous = "";
  let scheduled = 0;
  function scheduleMeasure() {
    if (!anchors.length || scheduled) return;
    scheduled = requestAnimationFrame(() => {
      scheduled = 0;
      measure();
    });
  }
  const mutations = new MutationObserver(scheduleMeasure);
  const resize = new ResizeObserver(scheduleMeasure);
  window.addEventListener("scroll", scheduleMeasure, true);
  window.addEventListener("resize", scheduleMeasure);
  window.addEventListener("transitionend", scheduleMeasure, true);
  const post = (type, data) =>
    parent.postMessage(
      { channel: "artifact-comment-geometry", type, ...data },
      "*",
    );
  const root = () => document.getElementById("root");
  const label = (el) =>
    (
      el.getAttribute("aria-label") ||
      el.getAttribute("alt") ||
      el.innerText ||
      el.localName
    )
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 100) || el.localName;
  function rect(el) {
    const { left, top, width, height } = el.getBoundingClientRect();
    return { left, top, width, height };
  }
  function select(el, x, y) {
    const path = [];
    let node = el;
    while (node !== root() && node?.parentElement && path.length < 64) {
      path.unshift(
        Array.prototype.indexOf.call(node.parentElement.children, node),
      );
      node = node.parentElement;
    }
    if (!el || node !== root()) return;
    const box = rect(el);
    if (!box.width || !box.height) return;
    const fraction = (n) => Math.max(0, Math.min(1, n));
    post("selected", {
      box,
      anchor: {
        path,
        tag: el.localName,
        label: label(el),
        element_id: el.id.length <= 120 ? el.id : "",
        x: fraction((x - box.left) / box.width),
        y: fraction((y - box.top) / box.height),
      },
    });
  }
  function find(anchor) {
    let el = anchor.element_id
      ? document.getElementById(anchor.element_id)
      : null;
    if (el && root()?.contains(el) && el.localName === anchor.tag) return el;
    if (!el) {
      el = root();
      for (const index of anchor.path) el = el?.children[index];
    }
    if (el?.localName === anchor.tag && label(el) === anchor.label) return el;
    // A responsive layout or a permission-dependent control can shift siblings.
    // Recover a unique matching element, leaving ambiguous targets in the list.
    let match = null;
    for (const candidate of root()?.getElementsByTagName(anchor.tag) || []) {
      if (label(candidate) !== anchor.label) continue;
      if (match) return null;
      match = candidate;
    }
    return match;
  }
  function measure() {
    const points = {};
    for (const { id, anchor } of anchors) {
      const el = find(anchor);
      if (!el) continue;
      const box = rect(el);
      const x = box.left + box.width * anchor.x,
        y = box.top + box.height * anchor.y;
      if (
        box.width &&
        box.height &&
        x >= 0 &&
        y >= 0 &&
        x < innerWidth &&
        y < innerHeight &&
        el.contains(document.elementFromPoint(x, y))
      )
        points[id] = { x, y };
    }
    const value = JSON.stringify(points);
    if (value !== previous) {
      previous = value;
      post("positions", { points });
    }
  }
  const cursorStyle = document.createElement("style");
  cursorStyle.textContent =
    "html[data-comment-picking] * {cursor: crosshair !important}";
  document.head.append(cursorStyle);
  function target(event) {
    const el =
      event.target.closest?.(
        "button,a,img,input,select,textarea,[role=button]",
      ) || event.target;
    return root()?.contains(el) ? el : null;
  }
  window.addEventListener(
    "pointermove",
    (event) => {
      if (!picking) return;
      const el = target(event);
      post("hover", { box: el ? rect(el) : null });
    },
    true,
  );
  for (const type of [
    "pointerdown",
    "pointerup",
    "mousedown",
    "mouseup",
    "click",
  ]) {
    window.addEventListener(
      type,
      (event) => {
        if (!picking) return;
        event.stopImmediatePropagation();
        if (type === "click") {
          event.preventDefault();
          select(target(event), event.clientX, event.clientY);
        }
      },
      true,
    );
  }
  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (event.source !== parent || msg?.channel !== "artifact-comment-controls")
      return;
    if (msg.type === "configure") {
      picking = msg.picking;
      anchors = msg.anchors;
      document.documentElement.toggleAttribute("data-comment-picking", picking);
      mutations.disconnect();
      resize.disconnect();
      previous = "";
      measure();
      if (anchors.length && root()) {
        mutations.observe(root(), {
          attributes: true,
          subtree: true,
          characterData: true,
          childList: true,
        });
        resize.observe(root());
        for (const { anchor } of anchors) {
          const el = find(anchor);
          if (el) resize.observe(el);
        }
      }
    } else if (msg.type === "locate") {
      const el = find(msg.anchor);
      el?.scrollIntoView({ block: "nearest", inline: "nearest" });
      measure();
    } else if (msg.type === "keyboard" && picking) {
      const elements = [
        ...(root()?.querySelectorAll(
          "h1,h2,h3,h4,p,li,button,a,img,input,label,th,td,[aria-label]",
        ) || []),
      ].filter((el) => el.getBoundingClientRect().width);
      const index = elements.indexOf(keyboardTarget);
      if (!elements.length) return;
      if (msg.key !== "Enter" || index < 0)
        keyboardTarget =
          elements[
            (index + (msg.key === "ArrowLeft" ? -1 : 1) + elements.length) %
              elements.length
          ];
      keyboardTarget.scrollIntoView({ block: "nearest" });
      const box = rect(keyboardTarget);
      if (msg.key === "Enter")
        select(
          keyboardTarget,
          box.left + box.width / 2,
          box.top + box.height / 2,
        );
      else post("hover", { box, label: label(keyboardTarget) });
    }
  });
  window.addEventListener(
    "keydown",
    (e) => {
      if (picking && e.key === "Escape") {
        e.preventDefault();
        post("cancel", {});
      }
    },
    true,
  );
})();
