import { useState, useRef } from "react";
import { useArtifact, useQueryParam } from "@artifact/sdk";
import {
  Play,
  ChevronLeft,
  ChevronRight,
  PanelLeftClose,
  Check,
  X,
} from "lucide-react";
const slides = [
  "A little more room",
  "From noise to focus",
  "Make space for the work",
];
export default function App() {
  const { state, action, can_edit } = useArtifact();
  const [param, setSlide] = useQueryParam("slide", "1");
  const parsed = Number(param),
    slide = Number.isInteger(parsed) && parsed >= 1 && parsed <= 3 ? parsed : 1;
  const [presenting, setPresenting] = useState(false),
    [note, setNote] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const presentRef = useRef(null),
    mainRef = useRef(null);
  function go(next) {
    setNote(null);
    setSlide(String(Math.min(3, Math.max(1, next))));
  }
  function exit() {
    setPresenting(false);
    requestAnimationFrame(() => presentRef.current?.focus());
  }
  async function save() {
    setBusy(true);
    setError("");
    try {
      await action("save_note", {
        slide,
        note: note ?? state.notes[slide - 1],
      });
      setNote(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  function keys(e) {
    if (["TEXTAREA", "INPUT", "BUTTON"].includes(e.target.tagName)) return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      go(slide + 1);
    }
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      go(slide - 1);
    }
    if (e.key === "Escape" && presenting) exit();
  }
  return (
    <main
      ref={mainRef}
      tabIndex={-1}
      onKeyDown={keys}
      className={`deck-app ${presenting ? "is-presenting" : ""}`}
    >
      <header className="deck-toolbar">
        <div>
          <PanelLeftClose size={17} />
          <span>Room to work</span>
          <small>Sample presentation</small>
        </div>
        <button
          ref={presentRef}
          onClick={() => {
            if (presenting) exit();
            else {
              setPresenting(true);
              mainRef.current?.focus();
            }
          }}
        >
          {presenting ? <X size={14} /> : <Play size={14} />}{" "}
          {presenting ? "End presentation" : "Present"}
        </button>
      </header>
      <div className="deck-workspace">
        <nav className="deck-thumbnails" aria-label="Slides">
          {slides.map((title, i) => (
            <button
              key={title}
              aria-current={slide === i + 1 ? "page" : undefined}
              onClick={() => go(i + 1)}
            >
              <span className={`deck-thumb thumb-${i}`}>
                <small>FIELDWORK / 2026</small>
                <strong>{title}</strong>
                <i>0{i + 1}</i>
              </span>
              <span>
                0{i + 1} <span>{title}</span>
              </span>
            </button>
          ))}
        </nav>
        <div className="deck-stage">
          <article
            className={`deck-slide slide-${slide}`}
            aria-label={`Slide ${slide}: ${slides[slide - 1]}`}
          >
            <div className="slide-running-head">
              <span>FIELDWORK</span>
              <span>A STUDIO PROPOSAL / 2026</span>
            </div>
            {slide === 1 && (
              <div className="slide-cover">
                <div>
                  <p>LESS NOISE. MORE INTENTION.</p>
                  <h1>
                    Good work
                    <br />
                    needs room.
                  </h1>
                  <span>A proposal for a calmer studio.</span>
                </div>
                <div className="room-art" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                  <i />
                </div>
              </div>
            )}
            {slide === 2 && (
              <div className="slide-process">
                <p>THE WAY WE WORK</p>
                <h1>
                  From noise
                  <br />
                  to focus.
                </h1>
                <div className="process-columns">
                  <div>
                    <span>01</span>
                    <h2>Make it visible.</h2>
                    <p>One place for projects, decisions, and the next step.</p>
                  </div>
                  <div>
                    <span>02</span>
                    <h2>Make it smaller.</h2>
                    <p>Clear priorities. Fewer open loops. Time to finish.</p>
                  </div>
                  <div>
                    <span>03</span>
                    <h2>Make it together.</h2>
                    <p>Share the work early. Leave useful feedback.</p>
                  </div>
                </div>
              </div>
            )}
            {slide === 3 && (
              <div className="slide-close">
                <p>START WITH ONE WEEK</p>
                <h1>
                  Make space
                  <br />
                  for the work.
                </h1>
                <div>
                  <p>
                    Monday
                    <br />
                    <strong>Choose one priority.</strong>
                  </p>
                  <p>
                    Wednesday
                    <br />
                    <strong>Share a work in progress.</strong>
                  </p>
                  <p>
                    Friday
                    <br />
                    <strong>Keep what helped.</strong>
                  </p>
                </div>
              </div>
            )}
            <footer className="slide-footer">
              <span>ROOM TO WORK</span>
              <span>0{slide} / 03</span>
            </footer>
          </article>
          <div className="deck-controls">
            <span role="status">{slides[slide - 1]}</span>
            <div>
              <button
                aria-label="Previous slide"
                disabled={slide === 1}
                onClick={() => go(slide - 1)}
              >
                <ChevronLeft size={17} />
              </button>
              <span>{slide} / 3</span>
              <button
                aria-label="Next slide"
                disabled={slide === 3}
                onClick={() => go(slide + 1)}
              >
                <ChevronRight size={17} />
              </button>
            </div>
          </div>
          {!presenting && (
            <div className="speaker-notes">
              <label htmlFor="speaker-note">Speaker notes</label>
              <div>
                <textarea
                  id="speaker-note"
                  value={note ?? state.notes[slide - 1]}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={600}
                  rows={2}
                  disabled={!can_edit}
                />
                <button
                  disabled={!can_edit || note === null || busy}
                  onClick={save}
                >
                  {busy ? "Saving…" : note === null ? "Saved" : "Save notes"}
                  <Check size={13} />
                </button>
              </div>
              {error && (
                <p role="alert" className="artifact-error">
                  {error}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
