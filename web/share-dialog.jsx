import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  FileCode2,
  FileJson2,
  Globe,
  LockKeyhole,
  MoreHorizontal,
  Pencil,
  Settings2,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import ArtifactPreview from "./artifact-preview";
import { api, tool } from "./api";

function Permission({ label, value, disabled, onChange }) {
  return (
    <span className="share-select">
      <select
        aria-label={label}
        value={value ? "interact" : "view"}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value === "interact")}
      >
        <option value="view">Can view</option>
        <option value="interact">Can interact</option>
      </select>
      <ChevronDown aria-hidden="true" />
    </span>
  );
}

export default function ShareDialog({ id, data, portal, onClose }) {
  const [tab, setTab] = useState("share"),
    [shares, setShares] = useState(null);
  const [access, setAccess] = useState({ mode: "private", can_edit: false });
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [names, setNames] = useState(""),
    [canEdit, setCanEdit] = useState(false);
  const [created, setCreated] = useState([]),
    [selected, setSelected] = useState("");
  const [copied, setCopied] = useState(""),
    [confirm, setConfirm] = useState(null);
  const [renaming, setRenaming] = useState(false),
    [title, setTitle] = useState(data.spec.title);
  const [content, setContent] = useState(null),
    [exportFormat, setExportFormat] = useState("source");
  const [manualCopy, setManualCopy] = useState("");
  const namesInput = useRef(null),
    accessSelect = useRef(null),
    opener = useRef(document.activeElement);
  const active = shares?.filter((s) => !s.revoked) || [];
  const invitation = created.find((s) => s.share_id === selected) || created[0];
  const privateLink = `${location.origin}/a/${id}`;

  async function load() {
    const result = await api(`/api/artifacts/${id}/shares`);
    setShares(result.shares);
    setAccess(result.general_access);
  }
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [id]);
  useEffect(() => {
    setCopied("");
    setManualCopy("");
  }, [tab, selected, created]);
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
      setCopied(label);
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
      if (confirm.kind === "public") {
        await api(
          `/api/artifacts/${id}/sharing`,
          { mode: "public", can_edit: false },
          "PATCH",
        );
      } else if (confirm.kind === "rotate") {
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
    if (mode === "private" && (active.length || access.mode === "public")) {
      setConfirm({ kind: "all" });
      return;
    }
    if (mode === "public" && access.mode !== "public") {
      setConfirm({ kind: "public" });
      return;
    }
    await run(async () => {
      await api(
        `/api/artifacts/${id}/sharing`,
        { mode, can_edit: editable },
        "PATCH",
      );
      await load();
      if (mode === "invited" && !active.length) namesInput.current?.focus();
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
  const invitationText = invitation
    ? `${data.spec.title}\n${location.origin}${invitation.url}\nAccess code: ${invitation.code}`
    : "";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        container={portal}
        ref={setContent}
        className="share-dialog"
        showCloseButton={false}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          e.target.querySelector('[role="tab"]')?.focus();
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          opener.current?.focus();
        }}
      >
        <div className="share-handle" aria-hidden="true" />
        <header className="share-header">
          <div className="share-thumbnail">
            <ArtifactPreview
              artifact={{
                id,
                title: data.spec.title,
                version: data.version,
                kind: data.spec.kind,
              }}
            />
          </div>
          <DialogTitle title={data.spec.title}>{data.spec.title}</DialogTitle>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Rename artifact"
            disabled={busy || created.length > 0}
            onClick={() => setRenaming(!renaming)}
          >
            <Pencil />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Sharing settings"
            onClick={() => {
              setTab("share");
              requestAnimationFrame(() => {
                accessSelect.current?.focus();
                accessSelect.current?.scrollIntoView({ block: "nearest" });
              });
            }}
          >
            <Settings2 />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close sharing"
            onClick={onClose}
          >
            <X />
          </Button>
        </header>
        <DialogDescription className="sr-only">
          Share this artifact, manage access, or export its source and saved
          data.
        </DialogDescription>
        {renaming && (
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
                onClick={() => setRenaming(false)}
              >
                Cancel
              </Button>
            </div>
          </form>
        )}
        <Tabs
          value={tab}
          onValueChange={(v) => {
            setTab(v);
            setConfirm(null);
          }}
          className="share-tabs"
        >
          <TabsList aria-label="Share or export">
            <TabsTrigger value="share">Share</TabsTrigger>
            <TabsTrigger value="export">Export</TabsTrigger>
          </TabsList>
          <div className="share-scroll">
            {error && (
              <Alert variant="destructive" className="share-error">
                <AlertDescription>{error}</AlertDescription>
                {shares === null && (
                  <Button
                    variant="ghost"
                    onClick={() => run(load)}
                    disabled={busy}
                  >
                    Try again
                  </Button>
                )}
              </Alert>
            )}
            <TabsContent value="share">
              <form className="share-add" onSubmit={add}>
                <Label htmlFor="share-names" className="share-invite-label">
                  Add people
                </Label>
                <Input
                  ref={namesInput}
                  id="share-names"
                  value={names}
                  onChange={(e) => setNames(e.target.value)}
                  placeholder="Names or emails, separated by commas"
                  aria-describedby="share-invite-help"
                  maxLength={1700}
                  required
                  disabled={busy || shares === null}
                />
                <p id="share-invite-help" className="share-hint">
                  Create an invitation, then send its link and access code to
                  the person.
                </p>
                {names.trim() && (
                  <div className="share-add-controls">
                    <Permission
                      label="New recipient permission"
                      value={canEdit}
                      disabled={busy}
                      onChange={setCanEdit}
                    />
                    <Button type="submit" disabled={busy}>
                      {busy ? "Adding…" : "Add people"}
                    </Button>
                  </div>
                )}
              </form>
              {invitation && (
                <section
                  className="share-invitation"
                  aria-label="New invitation"
                >
                  <div className="share-invitation-title">
                    <strong>Ready to share</strong>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setCreated([]);
                        setSelected("");
                      }}
                    >
                      Done
                    </Button>
                  </div>
                  {created.length > 1 ? (
                    <div className="share-invite-person">
                      <Label htmlFor="invite-person">Recipient</Label>
                      <select
                        id="invite-person"
                        value={invitation.share_id}
                        onChange={(e) => setSelected(e.target.value)}
                      >
                        {created.map((s) => (
                          <option key={s.share_id} value={s.share_id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <p>For {invitation.name}</p>
                  )}
                  <Label htmlFor="invite-link">Link</Label>
                  <Input
                    id="invite-link"
                    readOnly
                    value={`${location.origin}${invitation.url}`}
                    onFocus={(e) => e.target.select()}
                  />
                  <Label htmlFor="invite-code">Access code</Label>
                  <Input
                    id="invite-code"
                    readOnly
                    value={invitation.code}
                    onFocus={(e) => e.target.select()}
                  />
                  <p>
                    Send the link and code yourself. Codes are only shown here
                    once.
                  </p>
                </section>
              )}
              <section
                className="share-people"
                aria-labelledby="share-people-title"
              >
                <h3 id="share-people-title">People with access</h3>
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
                            onSelect={() => {
                              const known = created.find(
                                (c) => c.share_id === s.share_id,
                              );
                              copy(
                                known
                                  ? `${data.spec.title}\n${location.origin}${known.url}\nAccess code: ${known.code}`
                                  : `${location.origin}/s/${s.share_id}`,
                                known ? "Invitation copied" : "Link copied",
                              );
                            }}
                          >
                            <Copy />
                            {created.some((c) => c.share_id === s.share_id)
                              ? "Copy invitation"
                              : "Copy link"}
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
              <section
                className="share-access"
                aria-labelledby="share-access-title"
              >
                <h3 id="share-access-title">General access</h3>
                <div className="share-access-row">
                  <span className="share-avatar" aria-hidden="true">
                    {access.mode === "public" ? (
                      <Globe />
                    ) : active.length ? (
                      <Users />
                    ) : (
                      <LockKeyhole />
                    )}
                  </span>
                  <div>
                    <span className="share-select">
                      <select
                        ref={accessSelect}
                        aria-label="General access"
                        disabled={busy || shares === null}
                        value={access.mode}
                        onChange={(e) => changeAccess(e.target.value)}
                      >
                        <option value="private">Only you</option>
                        <option value="invited">People you add</option>
                        <option value="public">Anyone with the link</option>
                      </select>
                      <ChevronDown aria-hidden="true" />
                    </span>
                    <p>
                      {access.mode === "public"
                        ? "Anyone with this link can open the artifact and see its saved data. No code needed."
                        : active.length
                          ? "Use the menu beside a person’s name to get their invitation."
                          : "Add someone above to give them access."}
                    </p>
                  </div>
                </div>
                {access.mode === "public" && (
                  <div className="share-public-permission">
                    <span>Link permissions</span>
                    <Permission
                      label="Public link permission"
                      disabled={busy}
                      value={access.can_edit}
                      onChange={(value) => changeAccess("public", value)}
                    />
                  </div>
                )}
              </section>
              {confirm && (
                <div className="share-confirm" role="alert">
                  <strong>
                    {confirm.kind === "public"
                      ? "Allow anyone with the link?"
                      : confirm.kind === "all"
                        ? "Remove everyone’s access?"
                        : confirm.kind === "rotate"
                          ? `Replace the code for ${confirm.share.name}?`
                          : `Remove ${confirm.share.name}?`}
                  </strong>
                  <p>
                    {confirm.kind === "public"
                      ? "The artifact and its saved data will be visible without a login or code. Visitors can view, but cannot change saved data."
                      : confirm.kind === "rotate"
                        ? "Their old code will stop working and they’ll need to sign in again."
                        : "Existing links, codes and signed-in sessions will stop working."}
                  </p>
                  <div>
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => setConfirm(null)}
                    >
                      Cancel
                    </Button>
                    <Button
                      variant={
                        confirm.kind === "rotate" || confirm.kind === "public"
                          ? "default"
                          : "destructive"
                      }
                      disabled={busy}
                      onClick={confirmChange}
                    >
                      {confirm.kind === "public"
                        ? "Enable link sharing"
                        : confirm.kind === "rotate"
                          ? "Replace code"
                          : "Remove access"}
                    </Button>
                  </div>
                </div>
              )}
            </TabsContent>
            <TabsContent value="export">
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
                      Code, components, slides, assets, and saved data in one
                      JSON file.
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
                Artifact version {data.version}. Saved data is current at
                download time. Access codes and logins are excluded.
              </p>
            </TabsContent>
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
          </div>
          <footer className="share-footer">
            <p role="status">
              {copied ||
                (tab === "export"
                  ? "The file will be saved to your device."
                  : invitation
                    ? `Invitation for ${invitation.name}`
                    : access.mode === "public"
                      ? "Anyone with this link can open the artifact."
                      : "Only you can open this link. Send others an invitation instead.")}
            </p>
            <Button
              className="share-primary"
              disabled={busy || (tab === "share" && shares === null)}
              onClick={
                tab === "export"
                  ? download
                  : () =>
                      copy(
                        invitation
                          ? invitationText
                          : access.mode === "public"
                            ? `${location.origin}${access.url}`
                            : privateLink,
                        invitation
                          ? "Invitation copied"
                          : access.mode === "public"
                            ? "Link copied"
                            : "Copied. Only you can open this link.",
                      )
              }
            >
              {tab === "export" ? (
                <Download />
              ) : copied ? (
                <Check />
              ) : invitation ? (
                <Copy />
              ) : access.mode === "public" ? (
                <Globe />
              ) : (
                <LockKeyhole />
              )}
              {tab === "export"
                ? busy
                  ? "Preparing download…"
                  : "Download JSON"
                : invitation
                  ? "Copy invitation"
                  : access.mode === "public"
                    ? "Copy link"
                    : "Copy owner-only link"}
            </Button>
          </footer>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
