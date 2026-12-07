import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FileText } from "lucide-react";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useArtifact } from "@artifact/sdk";
import { fromMarkdown } from "mdast-util-from-markdown";
import { mdxFromMarkdown } from "mdast-util-mdx";
import { mdxjs } from "micromark-extension-mdxjs";

function Preview({ source }) {
  const tree = useMemo(() => {
    try {
      return fromMarkdown(source, {
        extensions: [mdxjs()],
        mdastExtensions: [mdxFromMarkdown()],
      });
    } catch (error) {
      return { error: error.message };
    }
  }, [source]);
  if (tree.error) return <p role="alert">MDX preview: {tree.error}</p>;
  function render(node, index) {
    const children = node.children?.map(render);
    const tags = {
      paragraph: "p",
      strong: "strong",
      emphasis: "em",
      blockquote: "blockquote",
      listItem: "li",
      inlineCode: "code",
      thematicBreak: "hr",
      break: "br",
    };
    if (node.type === "text") return node.value;
    if (node.type === "code")
      return (
        <pre key={index}>
          <code>{node.value}</code>
        </pre>
      );
    if (node.type === "list")
      return node.ordered ? (
        <ol start={node.start} key={index}>
          {children}
        </ol>
      ) : (
        <ul key={index}>{children}</ul>
      );
    if (node.type === "link" && /^(https?:\/\/|#)/i.test(node.url))
      return (
        <a key={index} href={node.url} target="_blank" rel="noreferrer">
          {children}
        </a>
      );
    if (
      node.type === "mdxJsxFlowElement" &&
      ["Callout", "Aside"].includes(node.name)
    ) {
      const title = node.attributes.find(
        (a) => a.name === "title" && typeof a.value === "string",
      )?.value;
      return (
        <aside key={index}>
          {title && <strong>{title}</strong>}
          {children}
        </aside>
      );
    }
    const tag = node.type === "heading" ? "h" + node.depth : tags[node.type];
    if (tag)
      return React.createElement(tag, { key: index }, node.value ?? children);
    return (
      <code key={index}>
        {source.slice(node.position.start.offset, node.position.end.offset)}
      </code>
    );
  }
  return <article className="mdx">{tree.children.map(render)}</article>;
}

function Placement({ config, sections, busy, error, onClose, onSubmit }) {
  const dialog = useRef(null);
  const [title, setTitle] = useState("");
  const [sectionId, setSectionId] = useState(config.sectionId);
  const [before, setBefore] = useState("");
  const section = sections.find((s) => s.id === sectionId);
  const move = config.kind === "move";
  const sectionOnly = config.kind === "section";
  useEffect(() => {
    dialog.current.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      aria-labelledby="placement-title"
    >
      <h2 id="placement-title">
        {move ? "Move page" : sectionOnly ? "New section" : "New page"}
      </h2>
      {!move && (
        <label>
          Title
          <Input
            autoFocus
            value={title}
            maxLength={120}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
      )}
      {!sectionOnly && (
        <>
          <label>
            Section
            <select
              aria-label="Section"
              value={sectionId}
              onChange={(e) => {
                setSectionId(Number(e.target.value));
                setBefore("");
              }}
            >
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            Position
            <select
              aria-label="Position"
              value={before}
              onChange={(e) => setBefore(e.target.value)}
            >
              <option value="">End of section</option>
              {section?.pages
                .filter((p) => p.id !== config.pageId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    Before {p.title}
                  </option>
                ))}
            </select>
          </label>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <footer>
        <Button variant="ghost" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button
          className="primary"
          disabled={busy || (!move && !title.trim())}
          onClick={() =>
            onSubmit({
              title: title.trim(),
              sectionId,
              before: before ? Number(before) : undefined,
            })
          }
        >
          {move ? "Move" : "Create"}
        </Button>
      </footer>
    </dialog>
  );
}

export default function DocumentEditor() {
  const { state, action, can_edit } = useArtifact();
  const [selected, select] = useState(null);
  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState({});
  const [placement, setPlacement] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dragging = useRef(null);
  const sections = state.sections;
  const section =
    sections.find((s) => s.pages.some((p) => p.id === selected)) ??
    sections.find((s) => s.pages.length) ??
    sections[0];
  const page =
    section?.pages.find((p) => p.id === selected) ?? section?.pages[0];
  const draft = drafts[page?.id] ?? page;
  const dirty = Boolean(drafts[page?.id]);
  async function run(name, input, done) {
    setBusy(true);
    setError("");
    try {
      const next = await action(name, input);
      done?.(next);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  function change(patch) {
    setDrafts((old) => ({
      ...old,
      [page.id]: { ...(old[page.id] ?? page), ...patch },
    }));
  }
  function discard() {
    setDrafts((old) => {
      const next = { ...old };
      delete next[page.id];
      return next;
    });
  }
  function start(e, kind, id) {
    dragging.current = { kind, id };
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", String(id));
  }
  function drop(e, sectionId, before) {
    e.preventDefault();
    e.stopPropagation();
    const item = dragging.current;
    dragging.current = null;
    if (!can_edit || busy || !item) return;
    if (item.kind === "section")
      run("move_section", { section_id: item.id, before_id: sectionId });
    else if (sectionId)
      run("move_page", {
        page_id: item.id,
        section_id: sectionId,
        before_id: before,
      });
  }
  function submit({ title, sectionId, before }) {
    if (placement.kind === "section")
      return run("add_section", { title }, () => setPlacement(null));
    if (placement.kind === "move")
      return run(
        "move_page",
        { page_id: placement.pageId, section_id: sectionId, before_id: before },
        () => setPlacement(null),
      );
    run(
      "add_page",
      { title, section_id: sectionId, before_id: before },
      (next) => {
        select(next.next_id - 1);
        setEditing(true);
        setPlacement(null);
      },
    );
  }
  return (
    <main className="notebook">
      <nav aria-label="Document outline">
        {sections.map((s, i) => (
          <section
            key={s.id}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => drop(e, s.id)}
          >
            <div
              className="group-heading"
              draggable={can_edit && !busy}
              onDragStart={(e) => start(e, "section", s.id)}
              onDragEnd={() => (dragging.current = null)}
            >
              <h2>{s.title}</h2>
              {can_edit && i > 0 && (
                <Button
                  variant="ghost"
                  title="Move section up"
                  aria-label={"Move " + s.title + " up"}
                  disabled={busy}
                  onClick={() =>
                    run("move_section", {
                      section_id: s.id,
                      before_id: sections[i - 1].id,
                    })
                  }
                >
                  ↑
                </Button>
              )}
            </div>
            {s.pages.map((p) => (
              <Button
                variant="ghost"
                key={p.id}
                className="page-link"
                aria-current={page?.id === p.id ? "page" : undefined}
                draggable={can_edit && !busy}
                onDragStart={(e) => start(e, "page", p.id)}
                onDragEnd={() => (dragging.current = null)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => drop(e, s.id, p.id)}
                onClick={() => {
                  select(p.id);
                  setError("");
                }}
              >
                <FileText size={14} aria-hidden="true" />
                {p.title}
                {drafts[p.id] && <small> •</small>}
              </Button>
            ))}
          </section>
        ))}
        {can_edit && (
          <div
            className="outline-actions"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => drop(e, undefined)}
          >
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() =>
                setPlacement({ kind: "page", sectionId: section.id })
              }
            >
              + New page
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => setPlacement({ kind: "section" })}
            >
              + Section
            </Button>
          </div>
        )}
      </nav>
      <div className="writing">
        {page && can_edit && (
          <div className="editor-tools">
            <Button
              variant="ghost"
              aria-pressed={!editing}
              onClick={() => setEditing(false)}
            >
              Read
            </Button>
            <Button
              variant="ghost"
              aria-pressed={editing}
              onClick={() => setEditing(true)}
            >
              Edit MDX
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() =>
                setPlacement({
                  kind: "move",
                  sectionId: section.id,
                  pageId: page.id,
                })
              }
            >
              Move page
            </Button>
          </div>
        )}
        {error && !placement && <p role="alert">{error}</p>}
        {page ? (
          <div className="sheet">
            {editing && can_edit ? (
              <>
                <label>
                  Page title
                  <Input
                    value={draft.title}
                    maxLength={120}
                    onChange={(e) => change({ title: e.target.value })}
                    disabled={busy}
                  />
                </label>
                <label>
                  MDX source
                  <textarea
                    value={draft.mdx}
                    maxLength={12000}
                    spellCheck
                    onChange={(e) => change({ mdx: e.target.value })}
                    disabled={busy}
                  />
                </label>
              </>
            ) : (
              <>
                <h1>{draft.title}</h1>
                <Preview source={draft.mdx} />
              </>
            )}
            {can_edit && dirty && (
              <footer>
                <span>Unsaved draft</span>
                <Button variant="ghost" disabled={busy} onClick={discard}>
                  Discard
                </Button>
                <Button
                  className="primary"
                  disabled={busy || !draft.title.trim()}
                  onClick={() =>
                    run(
                      "save_page",
                      {
                        page_id: page.id,
                        page_version: draft.page_version,
                        title: draft.title,
                        mdx: draft.mdx,
                      },
                      discard,
                    )
                  }
                >
                  Save page
                </Button>
              </footer>
            )}
          </div>
        ) : (
          <p>Add the first page to this document.</p>
        )}
      </div>
      {placement && (
        <Placement
          config={placement}
          sections={sections}
          busy={busy}
          error={error}
          onClose={() => {
            setPlacement(null);
            setError("");
          }}
          onSubmit={submit}
        />
      )}
    </main>
  );
}
