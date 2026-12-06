import { useEffect, useRef, useState } from "react";
import { useQueryParam, useAsset } from "@artifact/sdk";
function SlideImage({ id, alt }) {
  const url = useAsset(id);
  return url ? (
    <img src={url} alt={alt} />
  ) : (
    <p role="status">Loading image…</p>
  );
}
export default function Presentation() {
  const [value, setSlide] = useQueryParam("slide", "1");
  const n = Number(value),
    index = Number.isInteger(n) && n >= 1 && n <= slides.length ? n - 1 : 0;
  const [overview, setOverview] = useState(false),
    [notes, setNotes] = useState(false);
  const main = useRef(null),
    overviewButton = useRef(null);
  const slide = slides[index];
  function go(i) {
    setSlide(String(Math.max(0, Math.min(slides.length - 1, i)) + 1));
  }
  useEffect(() => {
    function key(e) {
      if (e.key === "Escape" && overview) {
        setOverview(false);
        overviewButton.current?.focus();
        return;
      }
      if (
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName) ||
        (e.key === " " && e.target.tagName === "BUTTON")
      )
        return;
      if (["ArrowRight", "PageDown", " "].includes(e.key)) {
        e.preventDefault();
        go(index + 1);
      }
      if (["ArrowLeft", "PageUp"].includes(e.key)) {
        e.preventDefault();
        go(index - 1);
      }
      if (e.key === "Home") {
        e.preventDefault();
        go(0);
      }
      if (e.key === "End") {
        e.preventDefault();
        go(slides.length - 1);
      }
    }
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [index, overview]);
  return (
    <main className="oa-presentation" ref={main} tabIndex={-1}>
      <div className="oa-deck-stage">
        {overview ? (
          <nav className="oa-slide-overview" aria-label="All slides">
            {slides.map((s, i) => (
              <button
                key={i}
                aria-current={index === i ? "page" : undefined}
                onClick={() => {
                  go(i);
                  setOverview(false);
                  main.current?.focus();
                }}
              >
                <small>{String(i + 1).padStart(2, "0")}</small>
                <strong>{s.title}</strong>
              </button>
            ))}
          </nav>
        ) : (
          <article
            className={`oa-slide oa-layout-${slide.layout}`}
            aria-label={`Slide ${index + 1}: ${slide.title}`}
          >
            <p className="oa-slide-number">
              {String(index + 1).padStart(2, "0")} /{" "}
              {String(slides.length).padStart(2, "0")}
            </p>
            <h1>{slide.title}</h1>
            {slide.body && <p className="oa-slide-body">{slide.body}</p>}
            {!!slide.bullets.length && (
              <ul>
                {slide.bullets.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            )}
            {!!slide.columns.length && (
              <div className="oa-slide-columns">
                {slide.columns.map((c, i) => (
                  <section key={i}>
                    <h2>{c.title}</h2>
                    <p>{c.body}</p>
                  </section>
                ))}
              </div>
            )}
            {slide.image_asset_id && (
              <div className="oa-slide-image">
                <SlideImage id={slide.image_asset_id} alt={slide.image_alt} />
              </div>
            )}
          </article>
        )}
      </div>
      <div className="oa-presentation-controls">
        <div>
          <button
            ref={overviewButton}
            aria-expanded={overview}
            onClick={() => setOverview(!overview)}
          >
            {overview ? "Back to slide" : "All slides"}
          </button>
          <button aria-expanded={notes} onClick={() => setNotes(!notes)}>
            Notes
          </button>
        </div>
        <div>
          <button
            aria-label="Previous slide"
            disabled={index === 0}
            onClick={() => go(index - 1)}
          >
            ←
          </button>
          <span role="status" aria-live="polite">
            {index + 1} / {slides.length}
            <span className="oa-sr-only"> — {slide.title}</span>
          </span>
          <button
            aria-label="Next slide"
            disabled={index === slides.length - 1}
            onClick={() => go(index + 1)}
          >
            →
          </button>
        </div>
      </div>
      {notes && (
        <aside className="oa-speaker-notes" aria-label="Speaker notes">
          <h2>Speaker notes</h2>
          <p>{slide.notes || "No notes for this slide."}</p>
          <small>
            Notes are visible to everyone with access to this presentation.
          </small>
        </aside>
      )}
    </main>
  );
}
