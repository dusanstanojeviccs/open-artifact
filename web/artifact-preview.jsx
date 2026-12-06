import { useEffect, useRef, useState } from "react";
import { PanelsTopLeft } from "lucide-react";

// Previews use the same opaque-origin sandbox as an opened artifact. This
// bridge deliberately has no action endpoint, owner operations or host routing.
export default function ArtifactPreview({ artifact }) {
  const container = useRef(null),
    frame = useRef(null),
    initializedWindow = useRef(null);
  const [visible, setVisible] = useState(false),
    [width, setWidth] = useState(220);
  const [document, setDocument] = useState(null),
    [initialized, setInitialized] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(entry.isIntersecting),
      { rootMargin: "100px" },
    );
    const resize = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    observer.observe(container.current);
    resize.observe(container.current);
    return () => {
      observer.disconnect();
      resize.disconnect();
    };
  }, []);
  useEffect(() => {
    setDocument(null);
    setInitialized(false);
    if (!visible) return;
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), 15000);
    (async () => {
      const response = await fetch(
        `/api/artifacts/${artifact.id}?view=runtime&version=${artifact.version}`,
        { signal: abort.signal },
      );
      if (!response.ok) throw Error("Preview unavailable");
      const data = await response.json();
      const code = await fetch(
        `/api/artifacts/${artifact.id}/bundle?version=${data.version}`,
        { signal: abort.signal },
      );
      if (!code.ok) throw Error("Preview unavailable");
      const bundle = await code.text();
      if (!abort.signal.aborted) setDocument({ data, bundle });
    })()
      .catch(() => {
        /* Keep the fallback; opening the app still works. */
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      clearTimeout(timeout);
      abort.abort();
    };
  }, [artifact.id, artifact.version, visible]);

  function initialize() {
    if (!document || !frame.current) return;
    const { data, bundle } = document;
    if (initializedWindow.current === frame.current.contentWindow) return;
    initializedWindow.current = frame.current.contentWindow;
    frame.current.contentWindow.postMessage(
      {
        channel: "artifact-init",
        bundle,
        css: data.spec.css,
        snapshot: {
          state: data.state,
          revision: data.revision,
          version: data.version,
          actor: data.actor,
          can_edit: false,
          query: {},
        },
      },
      "*",
    );
    setInitialized(true);
  }
  useEffect(() => {
    if (!document || !visible) return;
    const { data } = document,
      abort = new AbortController();
    const assets = new Map();
    let totalBytes = 0,
      requests = 0;
    const snapshot = {
      state: data.state,
      revision: data.revision,
      version: data.version,
      actor: data.actor,
      can_edit: false,
      query: {},
    };
    function send(message, transfer = []) {
      if (!abort.signal.aborted)
        frame.current?.contentWindow?.postMessage(
          { channel: "artifact-host", ...message },
          "*",
          transfer,
        );
    }
    async function message(event) {
      if (
        event.source !== frame.current?.contentWindow ||
        event.data?.channel !== "artifact"
      )
        return;
      const { id, method, params = {} } = event.data;
      if (method === "ready") {
        initialize();
        return;
      }
      if (!Number.isSafeInteger(id) || ++requests > 100) return;
      try {
        if (method === "refresh") {
          send({ id, result: snapshot });
          return;
        }
        if (method === "navigate") {
          if (
            typeof params.key !== "string" ||
            params.key.startsWith("__") ||
            params.key.length > 100 ||
            String(params.value).length > 2000
          )
            throw Error("Invalid preview route");
          if (params.value === null) delete snapshot.query[params.key];
          else snapshot.query[params.key] = String(params.value);
          send({ id, result: snapshot.query });
          return;
        }
        if (method !== "asset")
          throw Error("Open the artifact to make changes");
        const asset = data.spec.assets.find((item) => item.id === params.id);
        if (!asset || !asset.mime.startsWith("image/"))
          throw Error("Image unavailable in this preview");
        if (!assets.has(asset.id)) {
          if (assets.size >= 16 || totalBytes + asset.bytes > 16 * 1024 * 1024)
            throw Error("Preview image limit reached");
          totalBytes += asset.bytes;
          assets.set(
            asset.id,
            (async () => {
              const response = await fetch(
                `/api/artifacts/${artifact.id}/assets/${encodeURIComponent(asset.id)}`,
                { signal: abort.signal },
              );
              if (!response.ok) throw Error("Image unavailable");
              return response.arrayBuffer();
            })(),
          );
        }
        const bytes = (await assets.get(asset.id)).slice(0);
        send({ id, result: { bytes, mime: asset.mime } }, [bytes]);
      } catch (error) {
        send({ id, error: error.message });
      }
    }
    window.addEventListener("message", message);
    return () => {
      abort.abort();
      window.removeEventListener("message", message);
    };
  }, [document, visible]);

  return (
    <div ref={container} className="artifact-preview" aria-hidden="true">
      <PanelsTopLeft className="preview-fallback" strokeWidth={1.2} />
      {visible && document && (
        <iframe
          ref={frame}
          src="/frame"
          title={`Preview of ${artifact.title}`}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          tabIndex={-1}
          inert
          onLoad={initialize}
          className={initialized ? "is-ready" : ""}
          style={{
            width: 1200,
            height: 750,
            transform: `scale(${width / 1200})`,
          }}
        />
      )}
    </div>
  );
}
