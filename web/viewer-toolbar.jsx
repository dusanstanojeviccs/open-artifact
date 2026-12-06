import { useRef, useState } from "react";
import {
  Home,
  ChevronDown,
  Share2,
  Pin,
  RotateCw,
  Maximize,
  Minimize,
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
  fullscreen,
  onFullscreen,
  fullButton,
  portal,
  onName,
}) {
  const [versions, setVersions] = useState(false),
    [busy, setBusy] = useState(false);
  const titleTrigger = useRef(null),
    shareAfterClose = useRef(false);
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
            onCloseAutoFocus={(event) => {
              if (!shareAfterClose.current) return;
              // Finish the menu's focus cleanup before opening a modal dialog.
              event.preventDefault();
              shareAfterClose.current = false;
              titleTrigger.current?.focus();
              onShare();
            }}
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
                    onSelect={() => {
                      shareAfterClose.current = true;
                    }}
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
        {data?.spec.kind === "presentation" && (
          <Button
            ref={fullButton}
            variant="ghost"
            size="icon"
            onClick={onFullscreen}
            aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"}
            title={fullscreen ? "Exit fullscreen" : "Fullscreen"}
          >
            {fullscreen ? <Minimize /> : <Maximize />}
          </Button>
        )}
        {owner && (
          <Button
            variant="ghost"
            className="viewer-share"
            onClick={onShare}
            aria-label="Share"
            title="Share"
          >
            <Share2 />
            <span>Share</span>
          </Button>
        )}
      </div>
    </header>
  );
}
