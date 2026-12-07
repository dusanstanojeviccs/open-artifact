import { useRef, useState } from "react";
import {
  Home,
  ChevronDown,
  Share2,
  Eye,
  Link,
  Pin,
  RotateCw,
  History,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu";
import { tool } from "./api";

export default function ViewerToolbar({
  data,
  id,
  historical,
  onShare,
  onError,
  onPinned,
  portal,
  onName,
  commentToolbar,
}) {
  const [versions, setVersions] = useState(false),
    [busy, setBusy] = useState(false);
  const titleTrigger = useRef(null),
    shareTrigger = useRef(null),
    pendingDialog = useRef(null);
  function openSharing(screen, trigger) {
    pendingDialog.current = { screen, trigger: trigger.current };
  }
  function finishMenuClose(event) {
    const dialog = pendingDialog.current;
    if (!dialog) return;
    pendingDialog.current = null;
    event.preventDefault();
    // Open after the menu's dismiss and focus handlers have finished.
    setTimeout(() => onShare(dialog), 0);
  }
  function version(value) {
    const url = new URL(location.href);
    if (value === "live") url.searchParams.delete("__version");
    else url.searchParams.set("__version", value);
    location.href = url;
  }
  async function pin() {
    setBusy(true);
    try {
      await tool("pin_artifact", { artifact_id: id, pinned: !data.pinned });
      onPinned(!data.pinned);
    } catch (error) {
      onError(error.message);
    } finally {
      setBusy(false);
    }
  }
  const owner = data?.actor.role === "owner";
  return (
    <header className="viewer-bar">
      <Button asChild variant="ghost" size="icon" className="viewer-home">
        <a href="/" aria-label="All artifacts" title="All artifacts">
          <Home />
        </a>
      </Button>
      <div className="artifact-heading">
        <DropdownMenu
          modal={false}
          onOpenChange={(open) => {
            if (!open) setVersions(false);
          }}
        >
          <DropdownMenuTrigger asChild>
            <Button
              ref={titleTrigger}
              variant="ghost"
              className="artifact-title-button"
              disabled={!data}
              aria-label={`Artifact menu: ${data?.spec.title || "Opening artifact"}`}
            >
              <h1 title={data?.spec.title}>
                {data?.spec.title || "Opening artifact…"}
              </h1>
              <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            sideOffset={8}
            className="artifact-menu"
            container={portal}
            onCloseAutoFocus={finishMenuClose}
          >
            {versions ? (
              <>
                <DropdownMenuItem
                  onSelect={(event) => {
                    event.preventDefault();
                    setVersions(false);
                  }}
                >
                  ← Artifact menu
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuRadioGroup
                  aria-label="Artifact version"
                  value={historical || "live"}
                  onValueChange={version}
                >
                  <DropdownMenuRadioItem value="live">
                    Live · v{data?.current_version}
                  </DropdownMenuRadioItem>
                  {data?.versions.map((v) => (
                    <DropdownMenuRadioItem
                      key={v.version}
                      value={String(v.version)}
                    >
                      Preview v{v.version}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </>
            ) : (
              <>
                <DropdownMenuLabel className="artifact-menu-meta">
                  Version {data?.version}
                  {historical ? " · Read-only preview" : " · Live"}
                </DropdownMenuLabel>
                {owner && (
                  <DropdownMenuItem
                    onSelect={() => openSharing("home", titleTrigger)}
                  >
                    <Share2 />
                    Share
                  </DropdownMenuItem>
                )}
                {owner && (
                  <DropdownMenuItem disabled={busy} onSelect={pin}>
                    <Pin fill={data?.pinned ? "currentColor" : "none"} />
                    {data?.pinned ? "Unpin" : "Pin"}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={() => location.reload()}>
                  <RotateCw />
                  Refresh
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={(event) => {
                    event.preventDefault();
                    setVersions(true);
                  }}
                >
                  <History />
                  Version history
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <span className="artifact-byline">
          {owner
            ? "Artifact by you"
            : data
              ? `Shared with ${data.actor.name}`
              : ""}
        </span>
      </div>
      <div className="viewer-controls">
        <div ref={commentToolbar} />
        {data && (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                className="identity"
                aria-label={`${data.actor.name} · ${data.can_edit ? "Can interact" : "View only"}`}
                title={data.actor.name}
              >
                <span className="avatar" aria-hidden="true">
                  {data.actor.name[0]?.toUpperCase()}
                </span>
                <span className="sr-only">{data.actor.name}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="artifact-menu identity-menu"
              container={portal}
            >
              <DropdownMenuLabel>
                {data.actor.name}
                <span>{data.can_edit ? "Can interact" : "View only"}</span>
              </DropdownMenuLabel>
              {onName && (
                <form
                  className="public-name"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const name = new FormData(e.target).get("name");
                    setBusy(true);
                    try {
                      await onName(name);
                    } catch (error) {
                      onError(error.message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <Input
                    name="name"
                    aria-label="Your name"
                    defaultValue={data.actor.name}
                    maxLength={80}
                    required
                    disabled={busy}
                  />
                  <Button type="submit" size="sm" disabled={busy}>
                    Save
                  </Button>
                </form>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {owner && (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                ref={shareTrigger}
                variant="ghost"
                className="viewer-share"
                aria-label="Share"
                title="Share"
              >
                <Share2 />
                <span>Share</span>
                <ChevronDown className="share-chevron" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              container={portal}
              align="end"
              className="artifact-menu"
              onCloseAutoFocus={finishMenuClose}
            >
              <DropdownMenuItem
                onSelect={() => openSharing("home", shareTrigger)}
              >
                <Link />
                Share Link
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => openSharing("activity", shareTrigger)}
              >
                <Eye />
                View Activity
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </header>
  );
}
