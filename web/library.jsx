import { useEffect, useRef, useState } from "react";
import { Search, Pin, X, LogOut, PanelsTopLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { api, tool } from "./api";
import { ThemeToggle } from "./theme";
import ArtifactPreview from "./artifact-preview";

function edited(timestamp, clock) {
  const seconds = Math.max(0, Math.floor(clock / 1000) - timestamp);
  if (seconds < 60) return "Edited just now";
  if (seconds < 3600) return `Edited ${Math.floor(seconds / 60)} min. ago`;
  if (seconds < 86400) return `Edited ${Math.floor(seconds / 3600)} hr. ago`;
  const days = Math.floor(seconds / 86400);
  if (days < 30) return `Edited ${days} ${days === 1 ? "day" : "days"} ago`;
  return `Edited ${new Date(timestamp * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;
}
export default function Library({ user, Brand }) {
  const [data, setData] = useState(null),
    [error, setError] = useState(""),
    [pending, setPending] = useState(null);
  const [search, setSearch] = useState(
    new URLSearchParams(location.search).get("q") || "",
  );
  const [onlyPinned, setOnlyPinned] = useState(false),
    [clock, setClock] = useState(Date.now);
  const [copied, setCopied] = useState(false);
  const pinFocus = useRef(null);
  useEffect(() => {
    if (pinFocus.current) {
      document.querySelector(`[data-pin-id="${pinFocus.current}"]`)?.focus();
      pinFocus.current = null;
    }
  }, [data]);
  const load = () => {
    setError("");
    return api("/api/artifacts")
      .then(setData)
      .catch((e) => setError(e.message));
  };
  useEffect(() => {
    load();
    const tick = setInterval(() => setClock(Date.now()), 60000);
    return () => clearInterval(tick);
  }, []);
  function searchFor(value) {
    setSearch(value);
    const url = new URL(location.href);
    if (value) url.searchParams.set("q", value);
    else url.searchParams.delete("q");
    history.replaceState(null, "", url);
  }
  async function pin(artifact) {
    const opener = document.activeElement;
    setError("");
    setPending(artifact.id);
    try {
      await tool("pin_artifact", {
        artifact_id: artifact.id,
        pinned: !artifact.pinned,
      });
      const next = await api("/api/artifacts");
      if (
        opener?.dataset.pinId === artifact.id &&
        (document.activeElement === opener ||
          document.activeElement === document.body)
      )
        pinFocus.current = artifact.id;
      setData(next);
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
  const groups = [
    { title: "Pinned", id: "pinned", items: items.filter((a) => a.pinned) },
    { title: "Recents", id: "recents", items: items.filter((a) => !a.pinned) },
  ];
  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <Brand />
          <div className="user">
            <span className="user-name">{user.name}</span>
            <a className="library-connections" href="/connections">
              Connected clients
            </a>
            <ThemeToggle />
            <Button
              variant="ghost"
              onClick={async () => {
                try {
                  await api("/api/logout", { logout_csrf: user.logout_csrf });
                  location.reload();
                } catch (e) {
                  setError(e.message);
                }
              }}
            >
              <LogOut aria-hidden="true" />
              <span>Sign out</span>
            </Button>
          </div>
        </div>
      </header>
      <main className="library">
        <div className="library-heading">
          <h1>Artifacts</h1>
          <div className="library-search">
            <div className="search-field">
              <Label htmlFor="artifact-search" className="sr-only">
                Search artifacts
              </Label>
              <Search aria-hidden="true" />
              <Input
                id="artifact-search"
                type="search"
                value={search}
                placeholder="Search artifacts"
                onChange={(e) => searchFor(e.target.value)}
              />
              {search && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Clear search"
                  onClick={() => searchFor("")}
                >
                  <X aria-hidden="true" />
                </Button>
              )}
            </div>
            <Label className="pinned-filter" htmlFor="pinned-only">
              <Checkbox
                id="pinned-only"
                checked={onlyPinned}
                onCheckedChange={(value) => setOnlyPinned(value === true)}
              />
              Pinned only
            </Label>
          </div>
        </div>
        {data?.unavailable?.length > 0 && (
          <Alert>
            <AlertDescription>
              Unavailable artifacts
              <ul>
                {data.unavailable.map(({ id, reason }) => (
                  <li key={id}>
                    {id} — {reason}
                  </li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}
        {error && (
          <Alert variant="destructive" className="library-error">
            <AlertDescription>{error}</AlertDescription>
            {!data && (
              <Button variant="outline" size="sm" onClick={load}>
                Try again
              </Button>
            )}
          </Alert>
        )}
        {!data && !error && (
          <div
            className="library-loading"
            role="status"
            aria-label="Loading artifacts"
          >
            <span className="sr-only">Loading artifacts…</span>
            {[0, 1, 2].map((n) => (
              <div className="loading-row" key={n}>
                <Skeleton className="loading-preview" />
                <div>
                  <Skeleton className="loading-title" />
                  <Skeleton className="loading-time" />
                </div>
              </div>
            ))}
          </div>
        )}
        {data && (
          <p className="sr-only" role="status">
            {items.length} {items.length === 1 ? "artifact" : "artifacts"}
            {search ? " matching your search" : ""}
          </p>
        )}
        {data?.artifacts.length === 0 && !data.unavailable?.length ? (
          <div className="empty">
            <PanelsTopLeft aria-hidden="true" />
            <h2>No artifacts yet</h2>
            <p>Connect your AI to create your first app or presentation.</p>
            <code>{location.origin}/mcp</code>
            <Button
              variant="outline"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(`${location.origin}/mcp`);
                  setCopied(true);
                } catch {
                  setError("Select and copy the MCP address above.");
                }
              }}
            >
              {copied ? "Copied" : "Copy MCP address"}
            </Button>
          </div>
        ) : data?.artifacts.length > 0 && !items.length ? (
          <div className="empty">
            <Search aria-hidden="true" />
            <h2>No matching artifacts</h2>
            <p>Try a different search or clear your filters.</p>
            <Button
              variant="outline"
              onClick={() => {
                searchFor("");
                setOnlyPinned(false);
              }}
            >
              Clear filters
            </Button>
          </div>
        ) : (
          groups
            .filter((group) => group.items.length > 0)
            .map((group) => (
              <section
                key={group.id}
                className="artifact-group"
                aria-labelledby={`${group.id}-title`}
              >
                <h2 id={`${group.id}-title`}>{group.title}</h2>
                <div className="artifact-list">
                  {group.items.map((artifact) => {
                    const time = artifact.updated_at ?? artifact.created_at;
                    return (
                      <Card
                        key={artifact.id}
                        className="artifact-card"
                        role="article"
                      >
                        <a
                          className="artifact-open"
                          href={`/a/${artifact.id}`}
                          aria-labelledby={`title-${artifact.id}`}
                        >
                          <ArtifactPreview artifact={artifact} />
                          <div className="artifact-meta">
                            <h3 id={`title-${artifact.id}`}>
                              {artifact.title}
                            </h3>
                            <time
                              dateTime={new Date(time * 1000).toISOString()}
                              title={new Date(time * 1000).toLocaleString()}
                            >
                              {edited(time, clock)}
                            </time>
                          </div>
                        </a>
                        <Button
                          className="pin-artifact"
                          data-pin-id={artifact.id}
                          variant="ghost"
                          size="icon"
                          aria-label={`${artifact.pinned ? "Unpin" : "Pin"} ${artifact.title}`}
                          aria-pressed={artifact.pinned}
                          title={
                            artifact.pinned ? "Unpin artifact" : "Pin artifact"
                          }
                          disabled={pending !== null}
                          onClick={() => pin(artifact)}
                        >
                          <Pin
                            aria-hidden="true"
                            fill={artifact.pinned ? "currentColor" : "none"}
                          />
                        </Button>
                      </Card>
                    );
                  })}
                </div>
              </section>
            ))
        )}
      </main>
    </>
  );
}
