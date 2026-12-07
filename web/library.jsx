import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";
import { Search, X, LogOut, PanelsTopLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { api, tool } from "./api";
import { ThemeToggle } from "./theme";
import LibraryMenu from "./library-menu";
import ShareDialog from "./share-dialog";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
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
  const [dialog, setDialog] = useState(null);
  const [value, setValue] = useState("");
  const [notice, setNotice] = useState("");
  const [dialogError, setDialogError] = useState("");
  const focusAfterUpdate = useRef(null);
  function focusOptions(id) {
    (
      document.getElementById(`options-${id}`) ||
      document.getElementById("artifact-search")
    )?.focus();
  }
  useEffect(() => {
    if (focusAfterUpdate.current && !pending) {
      focusOptions(focusAfterUpdate.current);
      focusAfterUpdate.current = null;
    }
  }, [data, pending]);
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
  async function perform(action, artifact) {
    setPending(artifact.id);
    setError("");
    setDialogError("");
    setNotice("");
    try {
      if (action === "copy") {
        const link = `${location.origin}/a/${artifact.id}`;
        try {
          await navigator.clipboard.writeText(link);
          setNotice("Owner link copied");
        } catch {
          setNotice(`Select and copy the owner link: ${link}`);
        }
        focusAfterUpdate.current = artifact.id;
        return;
      }
      if (action === "pin") {
        await tool("pin_artifact", {
          artifact_id: artifact.id,
          pinned: !artifact.pinned,
        });
      } else if (action === "rename") {
        await tool("update_artifact", {
          artifact_id: artifact.id,
          expected_version: artifact.version,
          title: value.trim(),
        });
      } else {
        await api(`/api/artifacts/${artifact.id}/library`, { action });
        if (action === "delete")
          toast.success("Successfully deleted the artifact");
      }
      setDialog(null);
      focusAfterUpdate.current = artifact.id;
      await load();
    } catch (e) {
      (dialog ? setDialogError : setError)(e.message);
    } finally {
      setPending(null);
    }
  }
  function selectAction(action, artifact) {
    if (["rename", "delete", "share", "activity"].includes(action)) {
      if (action === "rename") setValue(artifact.title);
      setDialogError("");
      setDialog({ action, artifact });
    } else {
      perform(action, artifact);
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
    {
      title: "Recents",
      id: "recents",
      items: items.filter((a) => !a.pinned),
    },
  ];
  return (
    <>
      <Toaster position="top-center" />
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
        {notice && <p role="status">{notice}</p>}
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
                        <LibraryMenu
                          artifact={artifact}
                          busy={pending !== null}
                          onAction={selectAction}
                        />
                      </Card>
                    );
                  })}
                </div>
              </section>
            ))
        )}
      </main>
      {["share", "activity"].includes(dialog?.action) ? (
        <ShareDialog
          initialScreen={dialog.action === "activity" ? "activity" : "home"}
          id={dialog.artifact.id}
          data={{
            spec: { title: dialog.artifact.title },
            version: dialog.artifact.version,
            actor: user,
          }}
          portal={document.body}
          onClose={() => {
            setDialog(null);
            focusOptions(dialog.artifact.id);
          }}
        />
      ) : (
        dialog && (
          <Dialog
            open
            onOpenChange={(open) => {
              if (!open && !pending) setDialog(null);
            }}
          >
            <DialogContent
              onCloseAutoFocus={(e) => {
                e.preventDefault();
                focusOptions(dialog.artifact.id);
              }}
            >
              <DialogTitle>
                {dialog.action === "delete"
                  ? "Delete artifact?"
                  : "Rename artifact"}
              </DialogTitle>
              <DialogDescription>
                {dialog.action === "delete"
                  ? `“${dialog.artifact.title}” and its saved data will be permanently deleted. Its shared links will stop working.`
                  : "Choose a name for this artifact."}
              </DialogDescription>
              <form
                className="grid gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!pending) perform(dialog.action, dialog.artifact);
                }}
              >
                {dialog.action === "rename" && (
                  <div className="grid gap-2">
                    <Label htmlFor="library-edit">Artifact name</Label>
                    <Input
                      id="library-edit"
                      value={value}
                      onChange={(e) => setValue(e.target.value)}
                      maxLength={160}
                    />
                  </div>
                )}
                {dialogError && <p role="alert">{dialogError}</p>}
                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!!pending}
                    onClick={() => setDialog(null)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={
                      !!pending || (dialog.action === "rename" && !value.trim())
                    }
                    variant={
                      dialog.action === "delete" ? "destructive" : "default"
                    }
                  >
                    {dialog.action === "delete" ? "Delete" : "Save"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        )
      )}
    </>
  );
}
