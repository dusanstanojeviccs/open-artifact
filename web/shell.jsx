import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

async function api(path, body, method) {
  const res = await fetch(path, {
    method: method || (body ? "POST" : "GET"),
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) {
    const e = new Error(data.error || `Request failed (${res.status})`);
    e.status = res.status;
    throw e;
  }
  return data;
}
const tool = (name, args) => api(`/api/tools/${name}`, args);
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
      open artifact
      <span className="alpha">ALPHA</span>
    </a>
  );
}
function ErrorMessage({ error }) {
  return error ? (
    <p className="error" role="alert">
      {error}
    </p>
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
            <label>
              Access code
              <input
                name="code"
                type="password"
                autoComplete="off"
                required
                autoFocus
              />
            </label>
          ) : (
            <>
              <label>
                Username
                <input
                  name="username"
                  autoComplete="username"
                  required
                  autoFocus
                />
              </label>
              <label>
                Password
                <input
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                />
              </label>
            </>
          )}
          <ErrorMessage error={error} />
          <button className="primary" disabled={busy}>
            {busy ? "Opening…" : share ? "Open artifact →" : "Sign in →"}
          </button>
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
function Library({ user }) {
  const [data, setData] = useState(null),
    [error, setError] = useState(""),
    [pending, setPending] = useState(null);
  const [search, setSearch] = useState(
    new URLSearchParams(location.search).get("q") || "",
  );
  const [onlyPinned, setOnlyPinned] = useState(false);
  useEffect(() => {
    api("/api/artifacts")
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);
  async function pin(artifact) {
    setError("");
    setPending(artifact.id);
    try {
      await tool("pin_artifact", {
        artifact_id: artifact.id,
        pinned: !artifact.pinned,
      });
      setData(await api("/api/artifacts"));
    } catch (e) {
      setError(e.message);
    } finally {
      setPending(null);
    }
  }
  const items = (data?.artifacts || []).filter(
    (a) =>
      (!onlyPinned || a.pinned) &&
      `${a.title} ${a.kind}`
        .toLocaleLowerCase()
        .includes(search.trim().toLocaleLowerCase()),
  );
  return (
    <>
      <header className="topbar">
        <Brand />
        <div className="user">
          <span>{user.name}</span>
          <button
            className="quiet"
            onClick={async () => {
              try {
                await api("/api/logout", {});
                location.reload();
              } catch (e) {
                setError(e.message);
              }
            }}
          >
            Sign out
          </button>
        </div>
      </header>
      <main className="library">
        <div className="library-heading">
          <div>
            <h1>Artifacts</h1>
            <p className="muted">Apps and presentations on this server.</p>
          </div>
          <div className="count">
            {data?.artifacts.length ?? "—"} <span>artifacts</span>
          </div>
        </div>
        <div className="library-search">
          <label htmlFor="artifact-search">
            Search artifacts
            <input
              id="artifact-search"
              type="search"
              value={search}
              placeholder="Search by name or type"
              onChange={(e) => {
                setSearch(e.target.value);
                const u = new URL(location.href);
                if (e.target.value) u.searchParams.set("q", e.target.value);
                else u.searchParams.delete("q");
                history.replaceState(null, "", u);
              }}
            />
          </label>
          <label className="pinned-filter">
            <input
              type="checkbox"
              checked={onlyPinned}
              onChange={(e) => setOnlyPinned(e.target.checked)}
            />
            Pinned only
          </label>
        </div>
        <ErrorMessage error={error} />
        {!data && !error && <p role="status">Loading artifacts…</p>}
        {data && (
          <p className="library-results" role="status">
            {items.length} {items.length === 1 ? "artifact" : "artifacts"}
            {search ? " matching your search" : ""}
          </p>
        )}
        {data?.artifacts.length === 0 ? (
          <div className="empty">
            <h2>No artifacts yet</h2>
            <p>
              Connect an AI client to this MCP endpoint to create an app or
              presentation.
            </p>
            <code>{location.origin}/mcp</code>
          </div>
        ) : data && !items.length ? (
          <div className="empty">
            <h2>No matching artifacts</h2>
            <p>Change your search or turn off the pinned filter.</p>
            <button
              onClick={() => {
                setSearch("");
                setOnlyPinned(false);
                const u = new URL(location.href);
                u.searchParams.delete("q");
                history.replaceState(null, "", u);
              }}
            >
              Clear filters
            </button>
          </div>
        ) : (
          <div className="artifact-grid">
            {items.map((a) => (
              <article className="artifact-card" key={a.id}>
                <a className="artifact-open" href={`/a/${a.id}`}>
                  <div className="card-kind">
                    {a.kind === "presentation" ? "Presentation" : "App"}
                    <span aria-hidden="true">↗</span>
                  </div>
                  <div className="card-meta">
                    <h2>{a.title}</h2>
                    <span className="version">v{a.version}</span>
                  </div>
                  <p>
                    Created{" "}
                    {new Date(a.created_at * 1000).toLocaleDateString(
                      undefined,
                      { month: "short", day: "numeric", year: "numeric" },
                    )}
                  </p>
                </a>
                <button
                  className="pin-artifact"
                  aria-label={`${a.pinned ? "Unpin" : "Pin"} ${a.title}`}
                  aria-pressed={a.pinned}
                  disabled={pending !== null}
                  onClick={() => pin(a)}
                >
                  {pending === a.id ? "Saving…" : a.pinned ? "Pinned" : "Pin"}
                </button>
              </article>
            ))}
          </div>
        )}
      </main>
    </>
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
          <button
            className="quiet"
            onClick={onClose}
            aria-label="Close sharing"
          >
            ✕
          </button>
        </div>
        <p className="muted">
          Give each person their own access code and identity. Everyone with
          access sees the same saved data.
        </p>
        <form onSubmit={submit}>
          <label>
            Recipient name
            <input
              name="name"
              maxLength={80}
              required
              placeholder="e.g. Alex"
            />
          </label>
          <label className="checkbox">
            <input name="edit" type="checkbox" defaultChecked />
            Allow actions that change shared state
          </label>
          <button className="primary" disabled={busy}>
            Create access code
          </button>
        </form>
        <ErrorMessage error={error} />
        {created && (
          <div className="share-result">
            <strong>Ready for {created.name}</strong>
            <label>
              Link
              <input
                readOnly
                value={`${location.origin}${created.url}`}
                onFocus={(e) => e.target.select()}
              />
            </label>
            <label>
              Private access code
              <input
                readOnly
                value={created.code}
                onFocus={(e) => e.target.select()}
              />
            </label>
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
                <button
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
                </button>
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
      if (!Number.isSafeInteger(requestId)) return;
      try {
        let result;
        if (method === "action") {
          if (!live.current.can_edit)
            throw new Error("This artifact is read-only");
          result = await api(`/api/artifacts/${id}/actions`, params);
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
      <header className="viewer-bar">
        <Brand />
        <div className="artifact-heading">
          <h1>{data?.spec.title || "Opening artifact…"}</h1>
          {data && (
            <select
              aria-label="Artifact version"
              value={historical || "live"}
              onChange={(e) => {
                const u = new URL(location.href);
                if (e.target.value === "live")
                  u.searchParams.delete("__version");
                else u.searchParams.set("__version", e.target.value);
                location.href = u;
              }}
            >
              <option value="live">Live · v{data.current_version}</option>
              {data.versions.map((v) => (
                <option key={v.version} value={v.version}>
                  Preview v{v.version}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="viewer-controls">
          {data?.spec.kind === "presentation" && (
            <button ref={fullButton} onClick={toggleFullscreen}>
              {fullscreen ? "Exit fullscreen" : "Fullscreen"}
            </button>
          )}
          {data && (
            <span className="identity">
              <span className="avatar">{data.actor.name[0].toUpperCase()}</span>
              {data.actor.name}
              <small>{data.can_edit ? "Can interact" : "View only"}</small>
            </span>
          )}
          {data?.actor.role === "owner" && (
            <button onClick={() => setSharing(true)}>Share ↗</button>
          )}
        </div>
      </header>
      {updated && (
        <div className="notice">
          A new version is available.{" "}
          <button onClick={() => location.reload()}>Reload artifact</button>
        </div>
      )}
      {historical && (
        <div className="notice">
          Previewing version {historical} with current shared state. Actions are
          disabled.
        </div>
      )}
      <ErrorMessage error={error} />
      {data && bundle && (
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
  return parts[1] === "a" ? (
    <Viewer id={parts[2]} onUnauthorized={() => setUser(null)} />
  ) : (
    <Library user={user} />
  );
}
createRoot(document.getElementById("root")).render(<App />);
