import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

import { api, tool } from "./api";
import Library from "./library";
import OAuth from "./oauth";
import ViewerToolbar from "./viewer-toolbar";
import ArtifactIssue from "./artifact-issue";
import { createRecorder, diagnosticText } from "./diagnostics";
import "./theme";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Alert, AlertDescription } from "@/components/ui/alert";

function Brand() {
  return (
    <a className="brand" href="/">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <path
          fill="#ff354b"
          fillRule="evenodd"
          d="M12 39Q12 12 40 12H81L67 28H42Q29 28 29 42V63L12 81ZM88 61Q88 88 60 88H19L33 72H58Q71 72 71 58V37L88 19Z"
        />
      </svg>{" "}
      <span>Open Artifact</span>
    </a>
  );
}
function ErrorMessage({ error }) {
  return error ? (
    <Alert variant="destructive" className="error">
      <AlertDescription>{error}</AlertDescription>
    </Alert>
  ) : null;
}
function Login({ onLogin, share }) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const f = new FormData(e.target);
    try {
      const data = share
        ? await api(`/api/shares/${share}/redeem`, { code: f.get("code") })
        : await api("/api/login", {
            username: f.get("username"),
            password: f.get("password"),
          });
      onLogin(data);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="login-page">
      <header>
        <Brand />
      </header>
      <main className="login">
        <div className="eyebrow">
          {share ? "Shared artifact" : "Open Artifact"}
        </div>
        <h1>{share ? "Open a shared artifact" : "Sign in"}</h1>
        <p className="intro">
          {share
            ? "Enter your private access code to open this artifact."
            : "Sign in to see the apps and presentations on this server."}
        </p>
        <form onSubmit={submit}>
          {share ? (
            <Label>
              Access code
              <Input
                name="code"
                type="password"
                autoComplete="off"
                required
                autoFocus
              />
            </Label>
          ) : (
            <>
              <Label>
                Username
                <Input
                  name="username"
                  autoComplete="username"
                  required
                  autoFocus
                />
              </Label>
              <Label>
                Password
                <Input
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                />
              </Label>
            </>
          )}
          <ErrorMessage error={error} />
          <Button className="primary" disabled={busy}>
            {busy ? "Opening…" : share ? "Open artifact →" : "Sign in →"}
          </Button>
        </form>
        <p className="fine">
          {share
            ? "Your recipient name will appear in the artifact. Everyone with access can see its saved data, including your changes."
            : "Your artifacts and their data stay on your server."}
        </p>
      </main>
      <footer>
        OPEN ARTIFACT <span>Apps and presentations on your server.</span>
      </footer>
    </div>
  );
}
function ShareDialog({ id, onClose }) {
  const dialog = useRef(null);
  const [error, setError] = useState(""),
    [created, setCreated] = useState(null),
    [shares, setShares] = useState([]),
    [busy, setBusy] = useState(false);
  const load = () =>
    api(`/api/artifacts/${id}/shares`)
      .then((d) => setShares(d.shares))
      .catch((e) => setError(e.message));
  useEffect(() => {
    const opener = document.activeElement;
    dialog.current.showModal();
    load();
    return () => {
      opener?.focus();
    };
  }, []);
  async function submit(e) {
    e.preventDefault();
    const f = new FormData(e.target);
    setBusy(true);
    setError("");
    try {
      setCreated(
        await tool("create_share", {
          artifact_id: id,
          name: f.get("name"),
          can_edit: f.get("edit") === "on",
        }),
      );
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <dialog
        ref={dialog}
        className="modal"
        aria-labelledby="share-title"
        onCancel={onClose}
      >
        <div className="modal-title">
          <h2 id="share-title">Share this artifact</h2>
          <Button
            className="quiet"
            onClick={onClose}
            aria-label="Close sharing"
          >
            ✕
          </Button>
        </div>
        <p className="muted">
          Give each person their own access code and identity. Everyone with
          access sees the same saved data.
        </p>
        <form onSubmit={submit}>
          <Label>
            Recipient name
            <Input
              name="name"
              maxLength={80}
              required
              placeholder="e.g. Alex"
            />
          </Label>
          <Label className="checkbox">
            <Checkbox name="edit" defaultChecked />
            Allow actions that change shared state
          </Label>
          <Button className="primary" disabled={busy}>
            Create access code
          </Button>
        </form>
        <ErrorMessage error={error} />
        {created && (
          <div className="share-result">
            <strong>Ready for {created.name}</strong>
            <Label>
              Link
              <Input
                readOnly
                value={`${location.origin}${created.url}`}
                onFocus={(e) => e.target.select()}
              />
            </Label>
            <Label>
              Private access code
              <Input
                readOnly
                value={created.code}
                onFocus={(e) => e.target.select()}
              />
            </Label>
            <p className="fine">
              Copy this code now. It cannot be shown again.
            </p>
          </div>
        )}
        <div className="share-list">
          {shares
            .filter((s) => !s.revoked)
            .map((s) => (
              <div key={s.share_id}>
                <span>
                  {s.name}
                  <small>{s.can_edit ? "Can interact" : "View only"}</small>
                </span>
                <Button
                  className="quiet danger"
                  onClick={async () => {
                    try {
                      await api(
                        `/api/shares/${s.share_id}`,
                        undefined,
                        "DELETE",
                      );
                      await load();
                    } catch (e) {
                      setError(e.message);
                    }
                  }}
                >
                  Revoke
                </Button>
              </div>
            ))}
        </div>
      </dialog>
    </div>
  );
}
function query() {
  return Object.fromEntries(new URLSearchParams(location.search));
}
function Viewer({ id, onUnauthorized }) {
  const [data, setData] = useState(null),
    [bundle, setBundle] = useState(""),
    [error, setError] = useState(""),
    [sharing, setSharing] = useState(false),
    [updated, setUpdated] = useState(false),
    [connection, setConnection] = useState("Connecting…");
  const [fullscreen, setFullscreen] = useState(false);
  const [issue, setIssue] = useState(null);
  const recorder = useRef(createRecorder());
  const diagnosticRate = useRef({ start: 0, count: 0 });
  const viewer = useRef(null),
    fullButton = useRef(null);
  useEffect(() => {
    const changed = () => {
      setFullscreen(Boolean(document.fullscreenElement));
      if (!document.fullscreenElement) fullButton.current?.focus();
    };
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await viewer.current.requestFullscreen();
    } catch {
      setError(
        "Fullscreen is unavailable in this browser. You can still use the slide controls.",
      );
    }
  }
  const frame = useRef(null),
    live = useRef(null),
    ready = useRef(false),
    active = useRef(true);
  const historical = new URLSearchParams(location.search).get("__version");
  function reportFailure(detail, action = null, context = live.current) {
    const exception = {
      message: diagnosticText(detail.message || "Unknown artifact error", 2000),
      stack: diagnosticText(detail.stack, 4000),
      component_stack: diagnosticText(detail.componentStack, 4000),
    };
    recorder.current.add(
      action ? "action" : "browser",
      "error",
      exception.message,
    );
    // Keep the first failure's context even if React reports it again or a
    // rejected action also becomes an unhandled promise rejection.
    setIssue((previous) =>
      previous
        ? {
            ...previous,
            fatal: previous.fatal || detail.fatal === true,
            exception:
              previous.exception.message === exception.message
                ? {
                    ...previous.exception,
                    component_stack:
                      exception.component_stack ||
                      previous.exception.component_stack,
                  }
                : previous.exception,
          }
        : {
            time: new Date().toISOString(),
            server: location.origin,
            artifact: {
              id,
              title: context?.spec.title,
              url: `${location.origin}/a/${id}`,
            },
            version: context?.version,
            current_version: context?.current_version,
            revision: context?.revision,
            user: context?.actor,
            action,
            exception,
            fatal: detail.fatal === true,
          },
    );
  }
  function actionLogs(logs, action) {
    if (!Array.isArray(logs)) return;
    for (const entry of logs.slice(0, 50)) {
      if (entry && typeof entry.message === "string")
        recorder.current.add(
          `action:${diagnosticText(action, 100)}`,
          ["debug", "log", "info", "warn", "error"].includes(entry.level)
            ? entry.level
            : "log",
          entry.message,
        );
    }
  }
  const suffix = historical
    ? `?view=runtime&version=${encodeURIComponent(historical)}`
    : "?view=runtime";
  function snapshot(d) {
    return {
      state: d.state,
      revision: d.revision,
      version: d.version,
      actor: d.actor,
      can_edit: d.can_edit,
      query: query(),
    };
  }
  function send(message, transfer = []) {
    frame.current?.contentWindow?.postMessage(
      { channel: "artifact-host", ...message },
      "*",
      transfer,
    );
  }
  async function fetchState() {
    return api(`/api/artifacts/${id}${suffix}`);
  }
  async function load() {
    try {
      const d = await fetchState();
      const response = await fetch(
        `/api/artifacts/${id}/bundle?version=${d.version}`,
      );
      if (!response.ok) throw new Error("Unable to load artifact code");
      const b = await response.text();
      live.current = d;
      setData(d);
      setBundle(b);
      recorder.current.add(
        "host",
        "info",
        `Opened artifact version ${d.version}, revision ${d.revision}`,
      );
      setConnection("Connected · shared data");
    } catch (e) {
      if (e.status === 401) onUnauthorized();
      else setError(e.message);
      setConnection("Unable to connect");
    }
  }
  useEffect(() => {
    active.current = true;
    load();
    return () => {
      active.current = false;
    };
  }, [id]);
  useEffect(() => {
    if (!data || !bundle) return;
    function initialize() {
      frame.current?.contentWindow?.postMessage(
        {
          channel: "artifact-init",
          bundle,
          css: data.spec.css,
          snapshot: snapshot(live.current),
        },
        "*",
      );
    }
    if (ready.current) initialize();
    async function message(event) {
      if (
        event.source !== frame.current?.contentWindow ||
        event.data?.channel !== "artifact"
      )
        return;
      const { id: requestId, method, params = {} } = event.data;
      if (method === "ready" && !ready.current) {
        ready.current = true;
        initialize();
        return;
      }
      if (method === "diagnostic") {
        const now = Date.now();
        if (now - diagnosticRate.current.start > 5000)
          diagnosticRate.current = { start: now, count: 0 };
        if (
          ++diagnosticRate.current.count > 100 ||
          !params ||
          typeof params !== "object"
        )
          return;
        if (params.kind === "exception") reportFailure(params);
        else if (params.kind === "log")
          recorder.current.add(
            "browser",
            ["debug", "log", "info", "warn", "error"].includes(params.level)
              ? params.level
              : "log",
            params.message,
          );
        return;
      }
      if (!Number.isSafeInteger(requestId)) return;
      const requestContext = live.current;
      const actionContext =
        method === "action"
          ? {
              name: diagnosticText(params?.action, 100),
              request_id: diagnosticText(params?.request_id, 100),
              expected_version: Number.isSafeInteger(params?.expected_version)
                ? params.expected_version
                : null,
              expected_revision: Number.isSafeInteger(params?.expected_revision)
                ? params.expected_revision
                : null,
            }
          : null;
      try {
        let result;
        if (method === "action") {
          recorder.current.add(
            "host",
            "info",
            `Action requested: ${actionContext.name}`,
          );
          if (!live.current.can_edit)
            throw new Error("This artifact is read-only");
          result = await api(`/api/artifacts/${id}/actions`, params);
          actionLogs(result.logs, actionContext.name);
          recorder.current.add(
            "host",
            "info",
            `Action completed: ${actionContext.name}, revision ${result.revision}`,
          );
          if (result.revision >= live.current.revision) {
            live.current = { ...live.current, ...result };
            setData(live.current);
          }
        } else if (method === "refresh") {
          const d = await fetchState();
          if (d.version !== live.current.version) {
            setUpdated(true);
            throw new Error("A new version is available. Reload the artifact.");
          }
          if (d.revision >= live.current.revision) {
            live.current = d;
            setData(d);
          }
          result = snapshot(live.current);
        } else if (method === "navigate") {
          if (
            typeof params.key !== "string" ||
            params.key.startsWith("__") ||
            params.key.length > 100 ||
            String(params.value).length > 2000
          )
            throw new Error("Invalid query parameter");
          const url = new URL(location.href);
          if (params.value === null) url.searchParams.delete(params.key);
          else url.searchParams.set(params.key, String(params.value));
          history.pushState(null, "", url);
          result = query();
          send({ type: "snapshot", snapshot: { query: result } });
        } else if (method === "asset") {
          if (!live.current.spec.assets.some((a) => a.id === params.id))
            throw new Error("Asset not available in this artifact version");
          const response = await fetch(
            `/api/artifacts/${id}/assets/${encodeURIComponent(params.id)}`,
          );
          if (!response.ok) throw new Error("Unable to load asset");
          const bytes = await response.arrayBuffer();
          send(
            {
              id: requestId,
              result: { bytes, mime: response.headers.get("content-type") },
            },
            [bytes],
          );
          return;
        } else throw new Error("Unsupported artifact operation");
        if (active.current) send({ id: requestId, result });
      } catch (e) {
        if (active.current && method === "action") {
          actionLogs(e.diagnostics?.logs, actionContext.name);
          reportFailure(
            { message: e.message, stack: e.diagnostics?.stack },
            actionContext,
            requestContext,
          );
        }
        if (e instanceof TypeError)
          setConnection("Offline — changes cannot be saved");
        if (active.current) send({ id: requestId, error: e.message });
      }
    }
    const pop = () => send({ type: "snapshot", snapshot: { query: query() } });
    window.addEventListener("message", message);
    window.addEventListener("popstate", pop);
    return () => {
      window.removeEventListener("message", message);
      window.removeEventListener("popstate", pop);
    };
  }, [bundle, Boolean(data)]);
  useEffect(() => {
    if (!data) return;
    let running = false;
    const timer = setInterval(async () => {
      if (running || document.hidden) return;
      running = true;
      try {
        const d = await fetchState();
        if (!active.current) return;
        setConnection("Connected · shared data");
        if (d.version !== live.current.version) {
          setUpdated(true);
          return;
        }
        if (d.revision > live.current.revision) {
          live.current = d;
          setData(d);
          send({ type: "snapshot", snapshot: snapshot(d) });
        }
      } catch (e) {
        setConnection(
          e.status === 401
            ? "Access revoked"
            : "Offline — changes cannot be saved",
        );
        if (e.status === 401) {
          setError("Access has expired or been revoked.");
          setBundle("");
        }
      } finally {
        running = false;
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [Boolean(data)]);
  return (
    <div ref={viewer} className={`viewer ${fullscreen ? "is-fullscreen" : ""}`}>
      <ViewerToolbar
        data={data}
        id={id}
        historical={historical}
        onShare={() => setSharing(true)}
        onError={setError}
        onPinned={(pinned) => {
          live.current = { ...live.current, pinned };
          setData(live.current);
        }}
        fullscreen={fullscreen}
        onFullscreen={toggleFullscreen}
        fullButton={fullButton}
        portal={viewer.current}
      />
      {updated && (
        <div className="notice">
          A new version is available.{" "}
          <Button onClick={() => location.reload()}>Reload artifact</Button>
        </div>
      )}
      {historical && (
        <div className="notice">
          Previewing version {historical} with current shared state. Actions are
          disabled.
        </div>
      )}
      <ErrorMessage error={error} />
      {issue && (
        <ArtifactIssue
          issue={issue}
          recorder={recorder.current}
          onDismiss={() => setIssue(null)}
        />
      )}
      {data && bundle && !issue?.fatal && (
        <iframe
          ref={frame}
          src="/frame"
          title={data.spec.title}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
        />
      )}
      <footer className="viewer-footer">
        <span>{connection}</span>
        <span>Revision {data?.revision ?? "—"} · Open Artifact</span>
      </footer>
      {sharing && <ShareDialog id={id} onClose={() => setSharing(false)} />}
    </div>
  );
}
function App() {
  const parts = location.pathname.split("/");
  const share = parts[1] === "s" ? parts[2] : null;
  const [user, setUser] = useState(undefined),
    [sharedId, setSharedId] = useState(
      share ? sessionStorage.getItem(`share:${share}`) : null,
    );
  useEffect(() => {
    if (!share)
      api("/api/me")
        .then(setUser)
        .catch(() => setUser(null));
  }, []);
  if (share) {
    if (!sharedId)
      return (
        <Login
          share={share}
          onLogin={(d) => {
            sessionStorage.setItem(`share:${share}`, d.artifact_id);
            setSharedId(d.artifact_id);
          }}
        />
      );
    return (
      <Viewer
        id={sharedId}
        onUnauthorized={() => {
          sessionStorage.removeItem(`share:${share}`);
          setSharedId(null);
        }}
      />
    );
  }
  if (user === undefined)
    return <div className="loading">Opening your workspace…</div>;
  if (!user) return <Login onLogin={() => location.reload()} />;
  if (parts[1] === "oauth" || parts[1] === "connections")
    return <OAuth Brand={Brand} user={user} />;
  return parts[1] === "a" ? (
    <Viewer id={parts[2]} onUnauthorized={() => setUser(null)} />
  ) : (
    <Library user={user} Brand={Brand} />
  );
}
createRoot(document.getElementById("root")).render(<App />);
