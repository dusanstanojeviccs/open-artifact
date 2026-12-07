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
import ElementComments from "./element-comments";
import ShareDialog from "./share-dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";

function Brand({ href = "/" }) {
  return (
    <a className="brand" href={href}>
      <img
        src="/static/openartifact.svg"
        width="153"
        height="30"
        alt="Open Artifact"
      />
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
function Login({ onLogin, share, initialError = "" }) {
  const [error, setError] = useState(initialError),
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
        <Brand href="https://openartifact.sh/" />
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
function query() {
  return Object.fromEntries(new URLSearchParams(location.search));
}
function Viewer({
  id,
  link,
  testToken,
  onUnauthorized,
  onName,
  countOpen = true,
}) {
  const headers =
    testToken !== undefined
      ? { "X-Artifact-Test": testToken }
      : link
        ? { "X-Artifact-Link": link }
        : undefined;
  const [data, setData] = useState(null),
    [bundle, setBundle] = useState(""),
    [error, setError] = useState(""),
    [sharing, setSharing] = useState(false),
    [updated, setUpdated] = useState(false),
    [connection, setConnection] = useState("");
  const [issue, setIssue] = useState(null);
  const recorder = useRef(createRecorder());
  const diagnosticRate = useRef({ start: 0, count: 0 });
  const viewer = useRef(null);
  const [commentToolbar, setCommentToolbar] = useState(null);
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
    return api(`/api/artifacts/${id}${suffix}`, undefined, undefined, headers);
  }
  function applyUpdate(d) {
    const current = live.current;
    if (d.version !== undefined && d.version !== current.version) {
      setUpdated(true);
      return;
    }
    if (d.revision !== undefined && d.revision < current.revision) return;
    const permissionChanged =
      d.can_edit !== current.can_edit || d.actor?.name !== current.actor?.name;
    if (d.revision === current.revision && !permissionChanged) return;
    if (d.revision === undefined && !permissionChanged) return;
    live.current = { ...current, ...d };
    setData(live.current);
    send({ type: "snapshot", snapshot: snapshot(live.current) });
  }
  async function load() {
    try {
      const d = await fetchState();
      const response = await fetch(
        `/api/artifacts/${id}/bundle?version=${d.version}`,
        { headers },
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
      setConnection("");
    } catch (e) {
      if (e.status === 401 && testToken !== undefined)
        setError("This test session has expired or its link is incomplete.");
      else if (e.status === 401) onUnauthorized();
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
        if (link && countOpen) {
          fetch(`/api/artifacts/${id}/opens`, {
            method: "POST",
            headers,
            keepalive: true,
          }).catch(() => {});
        }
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
          result = await api(
            `/api/artifacts/${id}/actions`,
            params,
            "POST",
            headers,
          );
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
            { headers },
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
        if (active.current && method === "action" && e.status === 409) {
          try {
            applyUpdate(await fetchState());
          } catch {
            /* Reconnect will resync. */
          }
        } else if (active.current && method === "action") {
          actionLogs(e.diagnostics?.logs, actionContext.name);
          reportFailure(
            { message: e.message, stack: e.diagnostics?.stack },
            actionContext,
            requestContext,
          );
        }
        if (e instanceof TypeError)
          setConnection("Offline — changes cannot be saved");
        if (active.current)
          send({ id: requestId, error: e.message, status: e.status });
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
    let disposed = false,
      running = false,
      revoked = false,
      socket;
    let lastMessage = 0,
      lastAttempt = 0,
      retryDelay = 1000;
    function accessRevoked() {
      revoked = true;
      setConnection("Access revoked");
      setError("Access has expired or been revoked.");
      setBundle("");
      socket?.close();
    }
    function connect() {
      if (
        historical ||
        socket ||
        disposed ||
        revoked ||
        !navigator.onLine ||
        Date.now() - lastAttempt < retryDelay
      )
        return;
      lastAttempt = Date.now();
      const url = new URL(`/api/artifacts/${id}/live`, location.href);
      url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
      try {
        socket = new WebSocket(url);
      } catch {
        return;
      }
      const ws = socket;
      ws.onopen = () => {
        if (!disposed) ws.send(JSON.stringify({ link, test: testToken }));
      };
      ws.onmessage = ({ data }) => {
        if (disposed || revoked || ws !== socket) return;
        const update = JSON.parse(data);
        if (update.revoked) return accessRevoked();
        lastMessage = Date.now();
        retryDelay = 1000;
        setConnection("");
        applyUpdate(update);
      };
      ws.onclose = () => {
        if (ws !== socket) return;
        socket = null;
        lastMessage = 0;
        retryDelay = Math.min(retryDelay * 2, 30000);
      };
    }
    async function sync() {
      if (disposed || revoked || running) return;
      if (!navigator.onLine) {
        offline();
        return;
      }
      if (socket && Date.now() - (lastMessage || lastAttempt) > 10000)
        socket.close();
      connect();
      if (lastMessage && Date.now() - lastMessage < 10000) return;
      if (document.hidden) return;
      running = true;
      try {
        const d = await fetchState();
        if (disposed || revoked) return;
        setConnection("");
        applyUpdate(d);
      } catch (e) {
        if (disposed || revoked) return;
        if (e.status === 401 || e.status === 403) accessRevoked();
        else setConnection("Offline — changes cannot be saved");
      } finally {
        running = false;
      }
    }
    function offline() {
      socket?.close();
      setConnection("Offline — changes cannot be saved");
    }
    connect();
    const timer = setInterval(sync, 3000);
    window.addEventListener("offline", offline);
    window.addEventListener("online", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      disposed = true;
      clearInterval(timer);
      socket?.close();
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [Boolean(data), id, historical, link, testToken]);
  return (
    <div ref={viewer} className="viewer">
      {testToken !== undefined ? (
        <header className="viewer-bar">Test copy · {data?.spec.title}</header>
      ) : (
        <ViewerToolbar
          data={data}
          id={id}
          historical={historical}
          onShare={setSharing}
          onError={setError}
          onPinned={(pinned) => {
            live.current = { ...live.current, pinned };
            setData(live.current);
          }}
          portal={viewer.current}
          onName={onName}
          commentToolbar={setCommentToolbar}
        />
      )}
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
      {connection && (
        <div className="notice" role="status">
          {connection}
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
        <div className="viewer-stage">
          <iframe
            ref={frame}
            src="/frame"
            title={data.spec.title}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
          />
          {testToken === undefined && (
            <ElementComments
              key={id + ":" + data.version}
              id={id}
              data={data}
              frame={frame}
              toolbar={commentToolbar}
              link={link}
              historical={historical}
            />
          )}
        </div>
      )}
      {sharing && data && (
        <ShareDialog
          initialScreen={sharing.screen}
          returnFocus={sharing.trigger}
          id={id}
          data={data}
          portal={viewer.current}
          onClose={() => setSharing(false)}
        />
      )}
    </div>
  );
}
function PublicArtifact({ link }) {
  const [id, setId] = useState(sessionStorage.getItem(`public:${link}`));
  const [error, setError] = useState(""),
    [retry, setRetry] = useState(0),
    [identity, setIdentity] = useState(0);
  useEffect(() => {
    if (id) return;
    let active = true;
    api(`/api/public/${link}/open`, { name: "Guest" })
      .then((result) => {
        if (!active) return;
        sessionStorage.setItem(`public:${link}`, result.artifact_id);
        setId(result.artifact_id);
      })
      .catch((e) => {
        if (active)
          setError(
            e.status === 404
              ? "The owner has turned off this link."
              : e.message,
          );
      });
    return () => {
      active = false;
    };
  }, [id, retry, link]);
  if (error)
    return (
      <main className="public-link-error">
        <h1>This link is unavailable</h1>
        <p>{error}</p>
        <Button
          variant="outline"
          onClick={() => {
            setError("");
            setRetry((n) => n + 1);
          }}
        >
          Try again
        </Button>
      </main>
    );
  if (!id)
    return (
      <div className="loading" role="status">
        Opening artifact…
      </div>
    );
  return (
    <Viewer
      key={identity}
      countOpen={identity === 0}
      link={link}
      id={id}
      onUnauthorized={() => {
        sessionStorage.removeItem(`public:${link}`);
        setId(null);
      }}
      onName={async (name) => {
        await api(`/api/public/${link}/open`, { name });
        setIdentity((n) => n + 1);
      }}
    />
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
    if (!share && parts[1] !== "p" && parts[1] !== "test")
      api("/api/me")
        .then(setUser)
        .catch(() => setUser(null));
  }, []);
  const [inviteCode, setInviteCode] = useState(() =>
    share ? new URLSearchParams(location.hash.slice(1)).get("code") : null,
  );
  const [inviteError, setInviteError] = useState("");
  useEffect(() => {
    if (!inviteCode || !share) return;
    history.replaceState(
      history.state,
      "",
      location.pathname + location.search,
    );
    api(`/api/shares/${share}/redeem`, { code: inviteCode })
      .then(({ artifact_id }) => {
        sessionStorage.setItem(`share:${share}`, artifact_id);
        setSharedId(artifact_id);
      })
      .catch((error) => {
        sessionStorage.removeItem(`share:${share}`);
        setSharedId(null);
        setInviteError(error.message);
      })
      .finally(() => setInviteCode(null));
  }, [inviteCode, share]);
  if (inviteCode)
    return (
      <div className="loading" role="status">
        Opening invitation…
      </div>
    );
  if (parts[1] === "test")
    return <Viewer id={parts[2]} testToken={location.hash.slice(1)} />;
  if (parts[1] === "p") return <PublicArtifact link={parts[2]} />;
  if (share) {
    if (!sharedId)
      return (
        <Login
          share={share}
          initialError={inviteError}
          onLogin={(d) => {
            sessionStorage.setItem(`share:${share}`, d.artifact_id);
            setSharedId(d.artifact_id);
          }}
        />
      );
    return (
      <Viewer
        id={sharedId}
        link={share}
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
