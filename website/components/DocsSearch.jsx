import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
export default function DocsSearch({ className = "" }) {
  const id = useId();
  const root = useRef(null);
  const dialog = useRef(null);
  const input = useRef(null);
  const list = useRef(null);
  const opener = useRef(null);
  const [index, setIndex] = useState(null);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const router = useRouter();
  async function load() {
    setLoading(true);
    setError(false);
    try {
      const r = await fetch("/_next/static/chunks/nextra-data-en-US.json");
      if (!r.ok) throw new Error("Search index unavailable");
      setIndex(await r.json());
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }
  function open() {
    if (!dialog.current.open) opener.current = document.activeElement;
    setQuery("");
    dialog.current.showModal();
    input.current?.focus();
    if (!index && !loading) void load();
  }
  function close() {
    dialog.current?.close();
  }
  useEffect(() => {
    const handle = (e) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "k" &&
        root.current?.getClientRects().length
      ) {
        e.preventDefault();
        open();
      }
    };
    document.addEventListener("keydown", handle);
    return () => document.removeEventListener("keydown", handle);
  });
  const results = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!index || !terms.length) return [];
    return Object.entries(index)
      .map(([route, item]) => {
        const content = Object.values(item.data).join(" ").replace(/\s+/g, " ");
        const haystack = (item.title + " " + content).toLowerCase();
        return {
          route: route.replace(/\/$/, "") + "/",
          title: item.title,
          excerpt: content.slice(0, 125) + "…",
          score: terms.every((t) => haystack.includes(t))
            ? terms.reduce(
                (score, t) =>
                  score + (item.title.toLowerCase().includes(t) ? 10 : 1),
                0,
              )
            : 0,
        };
      })
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);
  }, [index, query]);
  return (
    <div ref={root} className={`doc-search ${className}`}>
      <button
        className="doc-search-trigger"
        aria-keyshortcuts="Control+k Meta+k"
        aria-haspopup="dialog"
        onClick={open}
      >
        <span>Search the docs…</span>
        <kbd>⌘ / Ctrl K</kbd>
      </button>
      <dialog
        ref={dialog}
        className="doc-search-dialog"
        aria-labelledby={id}
        onClose={() => {
          const target = opener.current?.isConnected
            ? opener.current
            : root.current?.querySelector(".doc-search-trigger");
          target?.focus({ preventScroll: true });
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            const r = e.currentTarget.getBoundingClientRect();
            if (
              e.clientX < r.left ||
              e.clientX > r.right ||
              e.clientY < r.top ||
              e.clientY > r.bottom
            )
              close();
          }
        }}
      >
        <div className="doc-search-heading">
          <h2 id={id}>Search the docs</h2>
          <button aria-label="Close docs search" onClick={close}>
            ×
          </button>
        </div>
        <input
          ref={input}
          type="search"
          aria-label="Search the docs"
          placeholder="Try Railway, MCP, or sharing…"
          value={query}
          maxLength={200}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              close();
            }
            if (e.key === "ArrowDown") {
              e.preventDefault();
              list.current?.querySelector("a")?.focus();
            }
            if (e.key === "Enter" && results.length) {
              e.preventDefault();
              close();
              void router.push(results[0].route);
            }
          }}
        />
        <div className="doc-search-results">
          {loading ? (
            <p role="status">Loading the docs…</p>
          ) : error ? (
            <div role="alert">
              <p>Search could not load. Check your connection and try again.</p>
              <button className="search-retry" onClick={load}>
                Try again
              </button>
            </div>
          ) : !query.trim() ? (
            <p>Find a guide, a setup step, or a detail about your server.</p>
          ) : results.length === 0 ? (
            <p role="status">No results for “{query}”. Try a shorter search.</p>
          ) : (
            <>
              <span className="sr-only" role="status">
                {results.length} pages found
              </span>
              <ul ref={list}>
                {results.map((r) => (
                  <li key={r.route}>
                    <Link href={r.route} onClick={close}>
                      <strong>{r.title}</strong>
                      <span>{r.excerpt}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div className="doc-search-help">
          Enter opens the first result · Esc closes search
        </div>
      </dialog>
    </div>
  );
}
