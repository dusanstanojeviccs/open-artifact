import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { GripVertical, Plus } from "lucide-react";
import React, { useRef, useState } from "react";
import { useArtifact } from "@artifact/sdk";

function Add({ label, busy, onAdd }) {
  const [open, setOpen] = useState(false),
    [value, setValue] = useState("");
  async function submit() {
    if (!value.trim() || busy) return;
    if (await onAdd(value)) {
      setValue("");
      setOpen(false);
    }
  }
  return open ? (
    <div className="composer">
      <Input
        autoFocus
        aria-label={label}
        maxLength={120}
        value={value}
        disabled={busy}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) submit();
          if (e.key === "Escape") setOpen(false);
        }}
      />
      <Button disabled={busy || !value.trim()} onClick={submit}>
        Add
      </Button>
      <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>
        Cancel
      </Button>
    </div>
  ) : (
    <Button
      variant="ghost"
      size="sm"
      className="add"
      disabled={busy}
      onClick={() => setOpen(true)}
    >
      <Plus aria-hidden="true" /> {label}
    </Button>
  );
}

export default function Kanban() {
  const { state, action, can_edit } = useArtifact();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const drag = useRef(null);
  const [hover, setHover] = useState(null);
  function resetDrag() {
    drag.current = null;
    setHover(null);
  }
  function touchTarget(e) {
    const target = document.elementFromPoint(e.clientX, e.clientY);
    const lane = target?.closest("[data-column]");
    if (!lane) return null;
    return {
      column_id: Number(lane.dataset.column),
      before_id:
        Number(target.closest("[data-card]")?.dataset.card) || undefined,
    };
  }
  async function run(name, input) {
    setError("");
    setBusy(true);
    try {
      await action(name, input);
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  function drop(e, column_id, before_id) {
    e.preventDefault();
    e.stopPropagation();
    if (can_edit && !busy && drag.current)
      run("move_card", { card_id: drag.current, column_id, before_id });
    resetDrag();
  }

  return (
    <main className="board">
      {error && <p role="alert">{error}</p>}
      <div className="lanes">
        {state.columns.map((column, index) => (
          <section
            key={column.id}
            aria-label={column.title}
            data-column={column.id}
            className={hover === column.id ? "lane targeted" : "lane"}
            onDragOver={(e) => {
              if (drag.current) {
                e.preventDefault();
                setHover(column.id);
              }
            }}
            onDrop={(e) => drop(e, column.id)}
          >
            <h2>
              {column.title}
              <span>{column.cards.length}</span>
            </h2>
            {column.cards.map((card) => (
              <article
                key={card.id}
                aria-label={card.title}
                data-card={card.id}
                draggable={can_edit && !busy}
                onDragStart={(e) => {
                  drag.current = card.id;
                  e.dataTransfer.setData("text/plain", String(card.id));
                  e.dataTransfer.effectAllowed = "move";
                }}
                onDragEnd={resetDrag}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => drop(e, column.id, card.id)}
              >
                <h3>
                  <label>
                    <Checkbox
                      checked={card.completed}
                      disabled={!can_edit || busy}
                      onCheckedChange={(checked) =>
                        run("set_card_completed", {
                          card_id: card.id,
                          completed: checked,
                        })
                      }
                    />
                    <span className={card.completed ? "checked" : ""}>
                      {card.title}
                    </span>
                  </label>
                  {can_edit && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="grip"
                      disabled={busy}
                      aria-label={"Move " + card.title}
                      title="Drag card or use Left and Right arrow keys"
                      onKeyDown={(e) => {
                        if (!["ArrowLeft", "ArrowRight"].includes(e.key))
                          return;
                        e.preventDefault();
                        const next =
                          state.columns[
                            index + (e.key === "ArrowRight" ? 1 : -1)
                          ];
                        if (next)
                          run("move_card", {
                            card_id: card.id,
                            column_id: next.id,
                          });
                      }}
                      onPointerDown={(e) => {
                        if (e.pointerType === "mouse") return;
                        e.currentTarget.setPointerCapture(e.pointerId);
                        drag.current = card.id;
                      }}
                      onPointerMove={(e) => {
                        if (!e.currentTarget.hasPointerCapture(e.pointerId))
                          return;
                        const lanes = e.currentTarget.closest(".lanes");
                        const edge = lanes.getBoundingClientRect();
                        if (e.clientX > edge.right - 40) lanes.scrollLeft += 20;
                        if (e.clientX < edge.left + 40) lanes.scrollLeft -= 20;
                        setHover(touchTarget(e)?.column_id);
                      }}
                      onPointerUp={(e) => {
                        if (!e.currentTarget.hasPointerCapture(e.pointerId))
                          return;
                        const destination = touchTarget(e);
                        if (destination && destination.before_id !== card.id)
                          run("move_card", {
                            card_id: card.id,
                            ...destination,
                          });
                        resetDrag();
                      }}
                      onPointerCancel={resetDrag}
                    >
                      <GripVertical />
                    </Button>
                  )}
                </h3>
                {card.items.length > 0 && (
                  <div className="items">
                    {card.items.map((item) => (
                      <label key={item.id}>
                        <Checkbox
                          checked={item.checked}
                          disabled={!can_edit || busy}
                          onCheckedChange={(checked) =>
                            run("set_item_checked", {
                              card_id: card.id,
                              item_id: item.id,
                              checked: checked,
                            })
                          }
                        />
                        <span className={item.checked ? "checked" : ""}>
                          {item.text}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
                {can_edit && (
                  <footer>
                    <Add
                      label="Checklist item"
                      busy={busy}
                      onAdd={(text) =>
                        run("add_item", { card_id: card.id, text })
                      }
                    />
                  </footer>
                )}
              </article>
            ))}
            {can_edit && (
              <Add
                label="New card"
                busy={busy}
                onAdd={(title) =>
                  run("add_card", { column_id: column.id, title })
                }
              />
            )}
          </section>
        ))}
        {can_edit && (
          <Add
            label="New column"
            busy={busy}
            onAdd={(title) => run("add_column", { title })}
          />
        )}
      </div>
    </main>
  );
}
