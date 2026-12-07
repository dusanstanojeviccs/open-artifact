import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import React, { useState } from "react";
import { useArtifact } from "@artifact/sdk";
import { Pencil, Trash2 } from "lucide-react";

function TaskEditor({
  label,
  value,
  onChange,
  onSave,
  onCancel,
  disabled,
  atLimit,
  children,
}) {
  const ready = !disabled && !atLimit && Boolean(value.trim());
  return (
    <div className="task-editor" role="group" aria-label={label}>
      <Input
        aria-label={label}
        placeholder={onCancel ? undefined : "Add a task…"}
        autoFocus={Boolean(onCancel)}
        maxLength={300}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing && ready)
            onSave();
          if (e.key === "Escape" && !disabled) onCancel?.();
        }}
      />
      <Button type="button" disabled={!ready} onClick={onSave}>
        {children}
      </Button>
      {onCancel && (
        <Button
          variant="outline"
          type="button"
          disabled={disabled}
          onClick={onCancel}
        >
          Cancel
        </Button>
      )}
    </div>
  );
}

export default function TodoList() {
  const { state, revision, version, action, can_edit } = useArtifact();
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(name, input, onSuccess, base) {
    setBusy(true);
    setError("");
    try {
      await action(name, input, base);
      onSuccess?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const tasks = state.tasks;
  return (
    <main className="checklist">
      <div className="progress-summary">
        <span>
          {tasks.filter((t) => t.completed).length} of {tasks.length} complete
        </span>
      </div>
      {can_edit && (
        <TaskEditor
          label="New task"
          value={draft}
          onChange={setDraft}
          disabled={busy}
          atLimit={tasks.length >= 200}
          onSave={() => save("add_task", { text: draft }, () => setDraft(""))}
        >
          Add task
        </TaskEditor>
      )}
      {!tasks.length && <p>No tasks yet.</p>}
      <ul>
        {tasks.map((task) => (
          <li key={task.id}>
            <Checkbox
              aria-label={task.text}
              checked={task.completed}
              disabled={!can_edit || busy}
              onCheckedChange={(checked) =>
                save("set_completed", {
                  id: task.id,
                  completed: checked,
                })
              }
            />
            {can_edit && editing?.id === task.id ? (
              <div className="rename-editor">
                {editing.original !== task.text && (
                  <p role="status">
                    Saved name changed to “{task.text}”. Cancel to keep it or
                    replace it with your draft.
                  </p>
                )}
                <TaskEditor
                  label="Task name"
                  value={text}
                  onChange={setText}
                  disabled={busy}
                  onCancel={() => setEditing(null)}
                  onSave={() =>
                    save(
                      "rename_task",
                      { id: task.id, text },
                      () => setEditing(null),
                      {
                        expected_version: version,
                        expected_revision: revision,
                      },
                    )
                  }
                >
                  {editing.original === task.text
                    ? "Save"
                    : "Replace saved name"}
                </TaskEditor>
              </div>
            ) : (
              <>
                <span className={task.completed ? "done" : ""}>
                  {task.text}
                </span>
                {can_edit && (
                  <>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      type="button"
                      aria-label={"Rename " + task.text}
                      disabled={busy}
                      onClick={() => {
                        setEditing({ id: task.id, original: task.text });
                        setText(task.text);
                      }}
                    >
                      <Pencil size={16} />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      type="button"
                      aria-label={"Remove " + task.text}
                      disabled={busy}
                      onClick={() => save("remove_task", { id: task.id })}
                    >
                      <Trash2 size={16} />
                    </Button>
                  </>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
