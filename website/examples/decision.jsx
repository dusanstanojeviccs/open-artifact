import { useState } from "react";
import { useArtifact } from "@artifact/sdk";
import { ArrowUpRight, Check, MousePointer2 } from "lucide-react";
const options = [
  {
    id: "editorial",
    label: "Editorial",
    type: "Warm. Considered. A little unexpected.",
    heading: "Objects for\nevery day.",
    color: "#a45238",
  },
  {
    id: "minimal",
    label: "Essential",
    type: "Quiet structure. Product first.",
    heading: "Less,\nbut better.",
    color: "#3e5a48",
  },
  {
    id: "expressive",
    label: "Expressive",
    type: "Bold type. A playful point of view.",
    heading: "Make room\nfor good.",
    color: "#665890",
  },
];
export default function App() {
  const { state, action, can_edit, actor } = useArtifact();
  const [chosen, setChosen] = useState(state.choice || "editorial");
  const [note, setNote] = useState(state.note || ""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const dirty = chosen !== state.choice || note !== state.note;
  async function save() {
    setBusy(true);
    setError("");
    try {
      await action("save_direction", { choice: chosen, note });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="decision-app">
      <header className="decision-top">
        <span>
          <MousePointer2 size={17} /> Design review
        </span>
        <span>
          Form & Field <i>/</i> Website direction
        </span>
        <span className="sample-label">Sample brief</span>
      </header>
      <div className="decision-body">
        <div className="decision-heading">
          <p className="eyebrow">01 / CHOOSE A DIRECTION</p>
          <h1>Same idea. Three ways in.</h1>
          <p>
            Pick the direction that feels right. Leave a note for the next
            iteration.
          </p>
        </div>
        <div
          className="direction-options"
          role="group"
          aria-label="Design directions"
        >
          {options.map((o, i) => (
            <button
              key={o.id}
              className={`direction-option ${o.id}`}
              aria-pressed={chosen === o.id}
              onClick={() => setChosen(o.id)}
            >
              <div className="direction-preview">
                <div className="mini-nav">
                  <strong>form & field</strong>
                  <span>
                    Shop <ArrowUpRight size={10} />
                  </span>
                </div>
                <div className="mini-content">
                  <small>MADE FOR LIVING</small>
                  <h2>{o.heading}</h2>
                  <div className="vase-scene" aria-hidden="true">
                    <div className="vase vase-one" />
                    <div className="vase vase-two" />
                    <div className="vase-stem" />
                  </div>
                  <span className="mini-shop">
                    Explore the collection <ArrowUpRight size={11} />
                  </span>
                </div>
                <div className="mini-footer">
                  <span>Fewer things. Better things.</span>
                  <span>2026</span>
                </div>
              </div>
              <div className="direction-label">
                <span>
                  <small>0{i + 1}</small>
                  <strong>{o.label}</strong>
                </span>
                <i aria-hidden="true">
                  {chosen === o.id && <Check size={14} />}
                </i>
              </div>
              <p>{o.type}</p>
            </button>
          ))}
        </div>
        <div className="decision-feedback">
          <div>
            <label htmlFor="direction-note">
              What should we keep or change?
            </label>
            <textarea
              id="direction-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={500}
              rows={2}
              placeholder="Keep the warm palette. Try a simpler navigation…"
              disabled={!can_edit}
            />
          </div>
          <div className="decision-save">
            <button
              className="artifact-primary"
              disabled={!can_edit || busy || !dirty}
              onClick={save}
            >
              {busy ? "Saving…" : dirty ? "Save direction" : "Direction saved"}
              <Check size={16} />
            </button>
            <span role="status">
              {!dirty && state.choice
                ? `Saved by ${state.by || actor.name}`
                : "Your choice is saved when you confirm."}
            </span>
          </div>
        </div>
        {error && (
          <p role="alert" className="artifact-error">
            {error}
          </p>
        )}
        <footer className="decision-footer">
          <span>A UI decision picker built with Open Artifact</span>
          <span>3 directions · 1 shared decision</span>
        </footer>
      </div>
    </main>
  );
}
