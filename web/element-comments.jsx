import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowUp,
  ChevronDown,
  MessageCircle,
  MousePointer2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "./api";

function send(frame, type, data = {}) {
  frame.current?.contentWindow?.postMessage(
    { channel: "artifact-comment-controls", type, ...data },
    "*",
  );
}
function validAnchor(a) {
  return (
    a &&
    typeof a.label === "string" &&
    a.label.length > 0 &&
    a.label.length <= 160 &&
    typeof a.tag === "string" &&
    /^[a-z0-9-]{1,64}$/.test(a.tag) &&
    typeof a.element_id === "string" &&
    a.element_id.length <= 128 &&
    Array.isArray(a.path) &&
    a.path.length <= 64 &&
    a.path.every((n) => Number.isInteger(n) && n >= 0) &&
    [a.x, a.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1)
  );
}
function validBox(b) {
  return b && [b.left, b.top, b.width, b.height].every(Number.isFinite);
}
function authorMark(name) {
  return Array.from(name.trim())[0]?.toUpperCase() || "•";
}
function CommentMeta({ comment }) {
  return (
    <div className="comment-meta">
      <span className="comment-avatar">{authorMark(comment.author)}</span>
      <strong>{comment.author}</strong>
      <time dateTime={new Date(comment.created_at * 1000).toISOString()}>
        {new Date(comment.created_at * 1000).toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
        })}
      </time>
    </div>
  );
}
export default function ElementComments({
  id,
  data,
  frame,
  toolbar,
  link,
  historical,
}) {
  const [picking, setPicking] = useState(false),
    [panel, setPanel] = useState(false);
  const [comments, setComments] = useState([]),
    [selected, setSelected] = useState(null);
  const [draft, setDraft] = useState(null),
    [body, setBody] = useState("");
  const [points, setPoints] = useState({}),
    [hover, setHover] = useState(null);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [loaded, setLoaded] = useState(false);
  const stage = useRef(null),
    prompt = useRef(null),
    addButton = useRef(null),
    listButton = useRef(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const readGeneration = useRef(0);
  const active = Boolean(picking || panel || draft || selected);
  const canPost = data.can_edit && !historical;
  const endpoint = `/api/artifacts/${id}/comments`;
  const version = data.version;
  const headers = link ? { "X-Artifact-Link": link } : undefined;
  const current = comments.find((c) => c.id === selected);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setSize(entry.contentRect),
    );
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    async function read() {
      const generation = ++readGeneration.current;
      try {
        const result = await api(
          `${endpoint}?version=${version}`,
          undefined,
          undefined,
          headers,
        );
        if (!stopped && generation === readGeneration.current) {
          setComments(result.comments);
          setLoaded(true);
        }
      } catch (e) {
        if (!stopped) setError(e.message);
      }
    }
    read();
    const timer = setInterval(read, 5000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [active, endpoint, version, link]);
  useEffect(() => {
    const anchors = active
      ? comments.map(({ id, anchor }) => ({ id, anchor }))
      : [];
    if (draft) anchors.push({ id: draft.id, anchor: draft.anchor });
    send(frame, "configure", { picking, anchors });
    return () => send(frame, "configure", { picking: false, anchors: [] });
  }, [active, picking, comments, draft, frame]);
  useEffect(() => {
    if (picking) prompt.current?.focus();
  }, [picking]);
  useEffect(() => {
    function receive(e) {
      if (
        !active ||
        e.source !== frame.current?.contentWindow ||
        e.data?.channel !== "artifact-comment-geometry"
      )
        return;
      const m = e.data;
      if (m.type === "positions" && m.points && typeof m.points === "object")
        setPoints(m.points);
      if (picking && m.type === "hover")
        setHover(
          validBox(m.box)
            ? { box: m.box, label: typeof m.label === "string" ? m.label : "" }
            : null,
        );
      if (
        picking &&
        m.type === "selected" &&
        validAnchor(m.anchor) &&
        validBox(m.box)
      ) {
        const id = crypto.randomUUID();
        setDraft({
          id,
          anchor: m.anchor,
          point: {
            x: m.box.left + m.box.width * m.anchor.x,
            y: m.box.top + m.box.height * m.anchor.y,
          },
        });
        setBody("");
        setPicking(false);
        setHover(null);
      }
      if (picking && m.type === "cancel") {
        setPicking(false);
        setHover(null);
        addButton.current?.focus();
      }
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [active, picking, frame]);
  function dismiss() {
    if (busy) return;
    if (draft || picking) {
      setDraft(null);
      setPicking(false);
      setHover(null);
      addButton.current?.focus();
    } else {
      setSelected(null);
      setPanel(false);
      listButton.current?.focus();
    }
    setError("");
  }
  useEffect(() => {
    const escape = (e) => {
      if (active && e.key === "Escape") {
        e.preventDefault();
        dismiss();
      }
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [active, picking, draft, busy]);
  function choose(c) {
    if (size.width < 680) setPanel(false);
    setSelected(c.id);
    setPicking(false);
    setHover(null);
    send(frame, "locate", { anchor: c.anchor });
  }
  async function submit(e) {
    e.preventDefault();
    if (busy || !body.trim()) return;
    setBusy(true);
    setError("");
    try {
      const result = await api(
        endpoint,
        { id: draft.id, anchor: draft.anchor, body: body.trim(), version },
        "POST",
        headers,
      );
      ++readGeneration.current;
      setComments(result.comments);
      setLoaded(true);
      setSelected(draft.id);
      setDraft(null);
      setPanel(true);
      listButton.current?.focus();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const point = points[draft?.id || selected] || draft?.point;
  const positioned =
    point && Number.isFinite(point.x) && Number.isFinite(point.y);
  const cardWidth = Math.min(308, size.width - 24);
  const place = {
    left: Math.max(
      12,
      Math.min(size.width - cardWidth - 12, (positioned ? point.x : 0) + 18),
    ),
    top: Math.max(
      12,
      Math.min(size.height - 230, (positioned ? point.y : 0) + 14),
    ),
    width: cardWidth,
  };
  return (
    <>
      {toolbar &&
        createPortal(
          <div className="comment-tools">
            {canPost && (
              <Button
                ref={addButton}
                size="icon"
                variant="ghost"
                title="Add a comment"
                aria-label="Add a comment"
                aria-pressed={picking || Boolean(draft)}
                disabled={busy || Boolean(draft)}
                onClick={() => {
                  setPicking(!picking);
                  setSelected(null);
                  setHover(null);
                  setError("");
                }}
              >
                <MessageCircle />
              </Button>
            )}
            <Button
              ref={listButton}
              size="icon"
              variant="ghost"
              title="Show all comments"
              aria-label="Show all comments"
              aria-expanded={panel}
              onClick={() => {
                setPanel(!panel);
                setSelected(null);
                setError("");
              }}
            >
              {canPost ? <ChevronDown /> : <MessageCircle />}
            </Button>
          </div>,
          toolbar,
        )}
      <div className="comments-overlay" ref={stage}>
        {picking && (
          <button
            className="comment-prompt"
            ref={prompt}
            onKeyDown={(e) => {
              if (["ArrowLeft", "ArrowRight", "Enter"].includes(e.key)) {
                e.preventDefault();
                send(frame, "keyboard", { key: e.key });
              }
            }}
            title="Use left and right arrows to choose an element, then press Enter"
          >
            <MousePointer2 size={15} />
            <span aria-live="polite">
              {hover?.label || "Select an element to comment"}
            </span>
            <kbd>Esc</kbd>
          </button>
        )}
        {picking && hover && (
          <div
            className="comment-highlight"
            style={{
              left: hover.box.left,
              top: hover.box.top,
              width: hover.box.width,
              height: hover.box.height,
            }}
          />
        )}
        {draft && positioned && (
          <span
            aria-hidden="true"
            className="comment-pin comment-draft-pin"
            style={{ left: point.x, top: point.y }}
          >
            {authorMark(data.actor.name)}
          </span>
        )}
        {active &&
          comments.map((c) => {
            const p = points[c.id];
            if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y))
              return null;
            return (
              <button
                key={c.id}
                className="comment-pin"
                style={{ left: p.x, top: p.y }}
                aria-label={`Comment by ${c.author} on ${c.anchor.label}`}
                disabled={Boolean(draft)}
                onClick={() => choose(c)}
              >
                {authorMark(c.author)}
              </button>
            );
          })}
        {panel && (
          <section className="comment-panel" aria-label="All comments">
            <header>
              <h2>All comments</h2>
              <span className="comment-total">
                {comments.length} · v{version}
              </span>
              <button
                aria-label="Close comments"
                onClick={() => {
                  setPanel(false);
                  setSelected(null);
                }}
              >
                <X size={17} />
              </button>
            </header>
            <div className="comment-list">
              {!comments.length ? (
                <p>{!loaded ? "Loading comments…" : "No comments yet."}</p>
              ) : (
                [...comments].reverse().map((c) => (
                  <button
                    key={c.id}
                    className="comment-row"
                    aria-pressed={selected === c.id}
                    disabled={Boolean(draft)}
                    onClick={() => choose(c)}
                  >
                    <CommentMeta comment={c} />
                    <small>{c.anchor.label}</small>
                    <span>{c.body}</span>
                  </button>
                ))
              )}
            </div>
          </section>
        )}
        {(draft || current) && (
          <section
            className="comment-card"
            style={place}
            aria-label={draft ? "New element comment" : "Element comment"}
          >
            <header>
              <small>
                {(draft || current).anchor.tag} ·{" "}
                {(draft || current).anchor.label}
              </small>
              <button
                aria-label="Close comment"
                disabled={busy}
                onClick={() => {
                  setDraft(null);
                  setSelected(null);
                  setError("");
                  (draft ? addButton : listButton).current?.focus();
                }}
              >
                <X size={15} />
              </button>
            </header>
            {draft ? (
              <form onSubmit={submit}>
                <textarea
                  autoFocus
                  aria-label="Your comment"
                  placeholder="Leave a comment…"
                  maxLength={2000}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.ctrlKey || e.metaKey))
                      submit(e);
                  }}
                />
                <footer>
                  <span>Visible to everyone with access</span>
                  <button
                    className="comment-submit"
                    aria-label="Post comment"
                    disabled={busy || !body.trim()}
                  >
                    <ArrowUp size={17} />
                  </button>
                </footer>
              </form>
            ) : (
              <>
                <CommentMeta comment={current} />
                <p>{current.body}</p>
                {!positioned && <small>Element outside the current view</small>}
              </>
            )}
          </section>
        )}
        {active && error && (
          <div role="alert" className="comment-error">
            {error}
          </div>
        )}
      </div>
    </>
  );
}
