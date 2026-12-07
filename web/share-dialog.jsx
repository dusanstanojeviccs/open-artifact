import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  FileJson2,
  Globe,
  LockKeyhole,
  MoreHorizontal,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";

import { api, tool } from "./api";

function CopyLabel({ copied, children }) {
  return copied ? (
    <>
      <Check />
      Copied
    </>
  ) : (
    <>
      <Copy />
      {children}
    </>
  );
}

function ShareSelect({
  id,
  label,
  value,
  disabled,
  onChange,
  portal,
  children,
}) {
  return (
    <Select value={value} disabled={disabled} onValueChange={onChange}>
      <SelectTrigger id={id} aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent container={portal} position="popper" align="start">
        {children}
      </SelectContent>
    </Select>
  );
}

function Permission({ value, onChange, ...props }) {
  return (
    <ShareSelect
      {...props}
      value={value ? "interact" : "view"}
      onChange={(next) => onChange(next === "interact")}
    >
      <SelectItem value="view">Can view</SelectItem>
      <SelectItem value="interact">Can interact</SelectItem>
    </ShareSelect>
  );
}

function OpenActivity({ name, detail, activity }) {
  const count = activity?.open_count || 0;
  return (
    <li className="share-activity-row">
      <strong>{name}</strong>
      <small>{detail}</small>
      <span>
        {count
          ? `${count} ${count === 1 ? "open" : "opens"}`
          : "No recorded opens"}
      </span>
      {count > 0 && (
        <small>
          Last opened{" "}
          {new Date(activity.last_opened_at * 1000).toLocaleString()}
        </small>
      )}
    </li>
  );
}

export default function ShareDialog({
  id,
  data,
  portal,
  onClose,
  initialScreen = "home",
  returnFocus,
}) {
  const [screen, setScreen] = useState(initialScreen),
    [shares, setShares] = useState(null);
  const [publicOpens, setPublicOpens] = useState(null);
  const [access, setAccess] = useState({ mode: "private", can_edit: false });
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [names, setNames] = useState(""),
    [canEdit, setCanEdit] = useState(false);
  const [created, setCreated] = useState([]),
    [selected, setSelected] = useState("");
  const [copied, setCopied] = useState(""),
    [confirm, setConfirm] = useState(null);
  const [title, setTitle] = useState(data.spec.title);
  const [content, setContent] = useState(null),
    [exportFormat, setExportFormat] = useState("source");
  const [manualCopy, setManualCopy] = useState("");
  const opener = useRef(returnFocus ?? document.activeElement);
  const titleRef = useRef(null);
  const sharingCsrf = useRef(null);
  const dragStart = useRef(null);
  const [mobile, setMobile] = useState(
    () => matchMedia("(max-width: 700px)").matches,
  );
  useEffect(() => {
    const media = matchMedia("(max-width: 700px)");
    const change = () => setMobile(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);
  useEffect(() => {
    titleRef.current?.focus();
  }, [screen, mobile]);
  useEffect(() => {
    if (mobile) return;
    function closeOnEscape(event) {
      if (
        event.key !== "Escape" ||
        content?.querySelector('[role="menu"][data-state="open"]') ||
        portal?.querySelector('[role="listbox"][data-state="open"]')
      )
        return;
      event.preventDefault();
      onClose();
    }
    window.addEventListener("keydown", closeOnEscape, true);
    return () => window.removeEventListener("keydown", closeOnEscape, true);
  }, [mobile, content, portal, onClose]);
  function navigate(next) {
    if (screen === "ready" && next !== "ready") {
      setCreated([]);
      setSelected("");
    }
    setScreen(next);
    setConfirm(null);
    setManualCopy("");
    setCopied("");
  }
  const active = shares?.filter((s) => !s.revoked) || [];
  const invitation = created.find((s) => s.share_id === selected) || created[0];
  const privateLink = `${location.origin}/a/${id}`;

  async function load() {
    const result = await api(`/api/artifacts/${id}/shares`);
    sharingCsrf.current = result.sharing_csrf;
    setShares(result.shares);
    setPublicOpens(result.public_opens);
    setAccess(result.general_access);
  }
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [id]);
  useEffect(() => {
    setCopied("");
    setManualCopy("");
  }, [screen, selected, created]);
  useEffect(() => {
    if (confirm)
      content
        ?.querySelector(".share-confirm")
        ?.scrollIntoView({ block: "nearest" });
  }, [confirm]);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(""), 2500);
    return () => clearTimeout(timer);
  }, [copied]);
  async function run(work) {
    if (busy) return;
    setBusy(true);
    setError("");
    setCopied("");
    setManualCopy("");
    try {
      await work();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function copy(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied({ target: label });
      setManualCopy("");
    } catch {
      setManualCopy(text);
    }
  }
  function remember(values) {
    setCreated((old) => [
      ...old.filter((s) => !values.some((v) => v.share_id === s.share_id)),
      ...values,
    ]);
    setSelected(values[0].share_id);
    navigate("ready");
  }
  async function add(e) {
    e.preventDefault();
    const recipients = [
      ...new Set(
        names
          .split(",")
          .map((n) => n.trim())
          .filter(Boolean),
      ),
    ];
    await run(async () => {
      const result = await api(`/api/artifacts/${id}/shares`, {
        names: recipients,
        can_edit: canEdit,
      });
      remember(result.shares);
      setNames("");
      await load();
    });
  }
  async function changePermission(share, value) {
    await run(async () => {
      await api(`/api/shares/${share.share_id}`, { can_edit: value }, "PATCH");
      await load();
    });
  }
  async function confirmChange() {
    await run(async () => {
      if (confirm.kind === "rotate") {
        remember([
          await api(`/api/shares/${confirm.share.share_id}/rotate`, {}, "POST"),
        ]);
      } else {
        await api(
          confirm.kind === "all"
            ? `/api/artifacts/${id}/shares`
            : `/api/shares/${confirm.share.share_id}`,
          undefined,
          "DELETE",
        );
        setCreated((old) =>
          confirm.kind === "all"
            ? []
            : old.filter((s) => s.share_id !== confirm.share.share_id),
        );
      }
      setConfirm(null);
      await load();
    });
  }
  async function changeAccess(mode, editable = false) {
    await run(async () => {
      const updated = await api(
        `/api/artifacts/${id}/sharing`,
        { mode, can_edit: editable, sharing_csrf: sharingCsrf.current },
        "PATCH",
      );
      setAccess(updated);
    });
  }
  async function rename(e) {
    e.preventDefault();
    await run(async () => {
      const current = await api(`/api/artifacts/${id}`);
      await tool("update_artifact", {
        artifact_id: id,
        expected_version: current.current_version,
        title: title.trim(),
      });
      // Reload the viewer as well as its title so its code version stays consistent.
      location.reload();
    });
  }
  async function download() {
    await run(async () => {
      const response = await fetch(
        `/api/artifacts/${id}/export?format=${exportFormat}&version=${data.version}`,
      );
      if (!response.ok)
        throw Error(
          (await response.json()).error || "Export failed. Try again.",
        );
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `open-artifact-${id}-v${data.version}-${exportFormat}.json`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
  const titles = {
    home: "Share " + data.spec.title,
    invite: "Private link",
    people: "People with access",
    activity: "Viewer activity",
    public: "Public link",
    ready: "Private link ready",
    export: "Export artifact",
    rename: "Rename artifact",
  };
  const descriptions = {
    home: "Who should be able to open this artifact?",
    invite: "Create a private link with a passcode.",
    people: "Manage access for each person.",
    activity:
      "Each open is attributed to the link used. Forwarded invitations appear under the original name.",
    public:
      "Anyone with this link can open the artifact and see its saved data.",
    ready: "The passcode is included in this link.",
    export: "Download a copy to your device.",
    rename: "Choose a name for this artifact.",
  };
  const disabled = busy || shares === null;
  function route(label, detail, Icon, page) {
    return (
      <button
        type="button"
        className="share-route"
        disabled={disabled}
        onClick={() => navigate(page)}
      >
        <span className="share-icon">
          <Icon />
        </span>
        <span>
          <strong>{label}</strong>
          <small>{detail}</small>
        </span>
        <ChevronRight />
      </button>
    );
  }
  const body = (
    <>
      {mobile && (
        <div
          className="share-grip"
          aria-hidden="true"
          onPointerDown={(e) => {
            dragStart.current = e.clientY;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerCancel={() => {
            dragStart.current = null;
          }}
          onPointerUp={(e) => {
            if (
              dragStart.current !== null &&
              e.clientY - dragStart.current > 40
            )
              onClose();
            dragStart.current = null;
          }}
        >
          <i />
        </div>
      )}
      <div
        className={
          screen === "public" ? "guided-header public-header" : "guided-header"
        }
      >
        {screen === "public" && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Back"
            onClick={() => navigate("home")}
          >
            <ArrowLeft />
          </Button>
        )}
        <div>
          <DialogTitle tabIndex={-1} ref={titleRef}>
            {titles[screen]}
          </DialogTitle>
          <DialogDescription
            className={screen === "public" ? "sr-only" : undefined}
          >
            {descriptions[screen]}
          </DialogDescription>
        </div>
        {screen === "home" && (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon"
                variant="ghost"
                aria-label="More artifact options"
              >
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent container={content} align="end">
              <DropdownMenuItem onSelect={() => navigate("rename")}>
                Rename artifact
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => navigate("export")}>
                Export
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => copy(privateLink, "Owner link copied")}
              >
                Copy owner-only link
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Button
          size="icon"
          variant="ghost"
          aria-label={
            screen === "activity" ? "Close activity" : "Close sharing"
          }
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      <div className="share-scroll">
        {screen !== "home" && screen !== "activity" && screen !== "public" && (
          <Button
            variant="ghost"
            className="guided-back"
            disabled={busy}
            onClick={() => navigate("home")}
          >
            <ArrowLeft /> Back
          </Button>
        )}
        {error && (
          <Alert variant="destructive">
            <AlertDescription>
              <span>{error}</span>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => run(load)}
              >
                Try again
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {screen === "home" && (
          <>
            {route(
              "Specific person",
              "Give one person a link and passcode.",
              UserRound,
              "invite",
            )}
            {route(
              "Anyone with the link",
              access.mode === "public"
                ? "Manage your public link."
                : "Share a view-only public link.",
              Globe,
              "public",
            )}
            {active.length > 0 &&
              route(
                "People with access",
                active.length + " invited",
                Users,
                "people",
              )}
          </>
        )}
        {screen === "activity" && shares === null && !error && (
          <p role="status">Loading activity…</p>
        )}
        {screen === "activity" && shares !== null && (
          <>
            <ul className="share-activity">
              {shares.map((share) => (
                <OpenActivity
                  key={share.share_id}
                  name={share.name}
                  detail={
                    share.revoked ? "Revoked invitation" : "Named invitation"
                  }
                  activity={share}
                />
              ))}
              <OpenActivity
                name="Public link"
                detail="All public visitors combined"
                activity={publicOpens}
              />
            </ul>
            <Button variant="outline" disabled={busy} onClick={() => run(load)}>
              Refresh activity
            </Button>
          </>
        )}
        {screen === "invite" && (
          <form className="guided-form" onSubmit={add}>
            <Label htmlFor="share-name">Name</Label>
            <Input
              id="share-name"
              value={names}
              placeholder="e.g. Alex"
              required
              maxLength={1700}
              disabled={disabled}
              onChange={(e) => setNames(e.target.value)}
            />
            <label htmlFor="new-permission">Permission</label>
            <Permission
              id="new-permission"
              value={canEdit}
              disabled={disabled}
              onChange={setCanEdit}
              portal={portal}
            />
            <p className="guided-hint">
              {canEdit
                ? "Can use this artifact and change its saved data."
                : "Can open the artifact and view its saved data."}
            </p>
            <Button
              className="guided-primary"
              type="submit"
              disabled={disabled || !names.trim()}
            >
              <LockKeyhole />
              Create a private link
            </Button>
          </form>
        )}
        {screen === "public" && (
          <div className="guided-form public-settings">
            <label className="public-toggle">
              <span className="public-setting-text">
                <strong>Make the artifact public</strong>
                <small id="public-access-detail">
                  Anyone with the link can view this artifact and its saved
                  data.
                </small>
              </span>
              <input
                aria-label="Make the artifact public"
                aria-describedby="public-access-detail"
                type="checkbox"
                checked={access.mode === "public"}
                disabled={disabled}
                onChange={(event) =>
                  changeAccess(event.target.checked ? "public" : "invited")
                }
              />
            </label>
            {access.mode === "public" && (
              <>
                <Input
                  aria-label="Public link"
                  readOnly
                  value={location.origin + access.url}
                  onFocus={(e) => e.target.select()}
                />
                <div className="public-permission">
                  <span>Link permission</span>
                  <Permission
                    portal={portal}
                    label="Public link permission"
                    value={access.can_edit}
                    disabled={disabled}
                    onChange={(val) => changeAccess("public", val)}
                  />
                </div>
                <Button
                  className="guided-primary"
                  disabled={disabled}
                  onClick={() => copy(location.origin + access.url, "public")}
                >
                  <CopyLabel copied={copied?.target === "public"}>
                    Copy public link
                  </CopyLabel>
                </Button>
              </>
            )}
          </div>
        )}
        {screen === "ready" && invitation && (
          <>
            <section className="share-invitation" aria-label="New invitation">
              <div className="share-invitation-title">
                <strong>Private link</strong>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setCreated([]);
                    setSelected("");
                    navigate("people");
                  }}
                >
                  Done
                </Button>
              </div>
              {created.length > 1 ? (
                <div className="share-invite-person">
                  <Label htmlFor="invite-person">Recipient</Label>
                  <ShareSelect
                    portal={portal}
                    id="invite-person"
                    value={invitation.share_id}
                    onChange={setSelected}
                  >
                    {created.map((s) => (
                      <SelectItem key={s.share_id} value={s.share_id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </ShareSelect>
                </div>
              ) : (
                <p>For {invitation.name}</p>
              )}
              <Label htmlFor="invite-link">Link</Label>
              <Input
                id="invite-link"
                readOnly
                value={location.origin + invitation.invitation_url}
                onFocus={(e) => e.target.select()}
              />
            </section>
            <Button
              className="guided-primary"
              onClick={() =>
                copy(
                  location.origin + invitation.invitation_url,
                  invitation.share_id,
                )
              }
            >
              <CopyLabel copied={copied?.target === invitation.share_id}>
                Copy invitation
              </CopyLabel>
            </Button>
          </>
        )}
        {screen === "people" && (
          <>
            <section className="share-people" aria-label="Access list">
              <div className="share-person">
                <span className="share-avatar" aria-hidden="true">
                  {data.actor.name[0]?.toUpperCase()}
                </span>
                <div className="share-person-name">
                  <strong>
                    {data.actor.name} <span>(you)</span>
                  </strong>
                </div>
                <span className="share-owner">Owner</span>
              </div>
              {shares === null ? (
                <p className="share-hint" role="status">
                  {error ? "Access list unavailable." : "Loading access…"}
                </p>
              ) : (
                active.map((s) => (
                  <div className="share-person" key={s.share_id}>
                    <span className="share-avatar" aria-hidden="true">
                      {s.name[0]?.toUpperCase()}
                    </span>
                    <div className="share-person-name">
                      <strong title={s.name}>{s.name}</strong>
                    </div>
                    <Permission
                      portal={portal}
                      label={`Permission for ${s.name}`}
                      value={s.can_edit}
                      disabled={busy}
                      onChange={(value) => changePermission(s, value)}
                    />
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Access options for ${s.name}`}
                          disabled={busy}
                        >
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        container={content}
                        align="end"
                        className="share-person-menu"
                      >
                        <DropdownMenuItem
                          onSelect={(event) => {
                            event.preventDefault();
                            copy(
                              location.origin + s.invitation_url,
                              s.share_id,
                            );
                          }}
                        >
                          <CopyLabel copied={copied?.target === s.share_id}>
                            Copy invitation
                          </CopyLabel>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() =>
                            setConfirm({ kind: "rotate", share: s })
                          }
                        >
                          New access code
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          onSelect={() =>
                            setConfirm({ kind: "remove", share: s })
                          }
                        >
                          Remove access
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                ))
              )}
            </section>
            <Button
              className="guided-primary"
              onClick={() => navigate("invite")}
            >
              <UserRound />
              Private link
            </Button>
            {active.length > 1 && (
              <Button
                variant="ghost"
                disabled={disabled}
                onClick={() => setConfirm({ kind: "all" })}
              >
                Remove everyone’s access
              </Button>
            )}
          </>
        )}
        {confirm && (
          <div className="share-confirm" role="alert">
            <strong>
              {confirm.kind === "rotate"
                ? "Replace this passcode?"
                : confirm.kind === "all"
                  ? "Remove everyone’s access?"
                  : "Remove " + confirm.share.name + "?"}
            </strong>
            <p>
              {confirm.kind === "rotate"
                ? "The old code will stop working."
                : confirm.kind === "all"
                  ? "All private and public links will stop working."
                  : "This person’s private link and passcode will stop working."}
            </p>
            <div>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => setConfirm(null)}
              >
                Cancel
              </Button>
              <Button disabled={busy} onClick={confirmChange}>
                {confirm.kind === "rotate" ? "Replace code" : "Remove access"}
              </Button>
            </div>
          </div>
        )}
        {screen === "export" && (
          <>
            <fieldset className="share-export">
              <legend>Download a copy</legend>
              <Label className="share-export-option">
                <input
                  type="radio"
                  name="export-format"
                  checked={exportFormat === "source"}
                  onChange={() => setExportFormat("source")}
                />
                <FileCode2 aria-hidden="true" />
                <span>
                  <strong>Artifact source</strong>
                  <small>
                    Code, components, slides, assets, and saved data in one JSON
                    file.
                  </small>
                </span>
              </Label>
              <Label className="share-export-option">
                <input
                  type="radio"
                  name="export-format"
                  checked={exportFormat === "state"}
                  onChange={() => setExportFormat("state")}
                />
                <FileJson2 aria-hidden="true" />
                <span>
                  <strong>Saved data</strong>
                  <small>The artifact’s current state as JSON.</small>
                </span>
              </Label>
            </fieldset>
            <p className="share-hint">
              Artifact version {data.version}. Saved data is current at download
              time. Access codes and logins are excluded.
            </p>
            <Button
              className="guided-primary"
              onClick={download}
              disabled={busy}
            >
              <Download />
              Download JSON
            </Button>
          </>
        )}
        {screen === "rename" && (
          <form className="share-rename" onSubmit={rename}>
            <Label htmlFor="artifact-title">Artifact name</Label>
            <div>
              <Input
                id="artifact-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={120}
                required
                autoFocus
              />
              <Button type="submit" disabled={busy || !title.trim()}>
                Save
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => navigate("home")}
              >
                Cancel
              </Button>
            </div>
          </form>
        )}
        {manualCopy && (
          <Label className="share-manual-copy">
            Select and copy this text
            <textarea
              readOnly
              value={manualCopy}
              onFocus={(e) => e.target.select()}
              autoFocus
            />
          </Label>
        )}
        {copied?.target === "Owner link copied" && (
          <p className="guided-feedback" role="status">
            Owner link copied
          </p>
        )}
      </div>
    </>
  );
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <DialogContent
        className={mobile ? "guided-drawer" : "guided-dialog"}
        container={portal}
        ref={setContent}
        showCloseButton={false}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          titleRef.current?.focus();
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          opener.current?.focus();
        }}
      >
        {body}
      </DialogContent>
    </Dialog>
  );
}
