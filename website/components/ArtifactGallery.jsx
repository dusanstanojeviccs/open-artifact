import { useRef, useState } from "react";
import screenshots from "../examples/screenshots.json";

export default function ArtifactGallery() {
  const [selected, setSelected] = useState(0);
  const dialog = useRef(null);
  const activeImage = useRef(null);
  const touch = useRef(null);
  const current = screenshots[selected];
  function go(index) {
    setSelected((index + screenshots.length) % screenshots.length);
  }
  function navigate(event) {
    const keys = {
      ArrowRight: selected + 1,
      ArrowLeft: selected - 1,
      Home: 0,
      End: screenshots.length - 1,
    };
    if (keys[event.key] === undefined) return;
    event.preventDefault();
    go(keys[event.key]);
  }
  return (
    <section
      className="artifact-gallery"
      id="examples"
      aria-label="Artifact examples"
      aria-roledescription="carousel"
      onKeyDown={navigate}
    >
      <div
        className="coverflow-stage"
        onTouchStart={(e) => {
          touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        }}
        onTouchEnd={(e) => {
          if (!touch.current) return;
          const dx = e.changedTouches[0].clientX - touch.current.x,
            dy = e.changedTouches[0].clientY - touch.current.y;
          if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5)
            go(selected + (dx < 0 ? 1 : -1));
          touch.current = null;
        }}
      >
        {screenshots.map((item, index) => {
          let distance =
            (index - selected + screenshots.length) % screenshots.length;
          if (distance > screenshots.length / 2) distance -= screenshots.length;
          const active = distance === 0,
            visible = Math.abs(distance) <= 1;
          const position =
            distance < 0 ? "before" : distance > 0 ? "after" : "current";
          const content = (
            <img
              src={item.desktop.src}
              width={item.desktop.width}
              height={item.desktop.height}
              alt={active ? item.description : ""}
              draggable="false"
              fetchPriority={index === 0 ? "high" : "auto"}
            />
          );
          return (
            <div
              key={item.id}
              className={`coverflow-card ${position}`}
              data-active={active}
              data-screen={item.id}
              hidden={!visible}
              aria-hidden={!active || undefined}
            >
              <button
                ref={active ? activeImage : undefined}
                tabIndex={active ? 0 : -1}
                aria-label={`Enlarge: ${item.name}`}
                aria-haspopup="dialog"
                onClick={() => {
                  go(index);
                  dialog.current.showModal();
                }}
              >
                {content}
                {active && <span className="enlarge-hint" aria-hidden="true">Enlarge</span>}
              </button>
            </div>
          );
        })}
      </div>
      <div className="coverflow-caption">
        <div className="coverflow-title" aria-live="polite" aria-atomic="true">
          <span className="mono">{current.group}</span>
          <strong>{current.name}</strong>
        </div>
        <div className="coverflow-controls">
          <button
            onClick={() => go(selected - 1)}
            aria-label="Previous example"
          >
            <span aria-hidden="true">←</span>
          </button>
          <span
            className="mono"
            aria-label={`Example ${selected + 1} of ${screenshots.length}`}
          >
            {String(selected + 1).padStart(2, "0")}{" "}
            <i>/ {String(screenshots.length).padStart(2, "0")}</i>
          </span>
          <button onClick={() => go(selected + 1)} aria-label="Next example">
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>
      <dialog
        ref={dialog}
        className="gallery-dialog"
        aria-labelledby="gallery-dialog-title"
        onClose={() => activeImage.current?.focus({ preventScroll: true })}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current.close();
        }}
      >
        <div className="gallery-dialog-panel">
          <div className="gallery-dialog-row">
            <span className="mono">{selected + 1} / {screenshots.length}</span>
            <button aria-label="Close" onClick={() => dialog.current.close()}>×</button>
          </div>
          <img src={current.desktop.src} alt={current.description} width={current.desktop.width} height={current.desktop.height} />
          <div className="gallery-dialog-row">
            <h2 id="gallery-dialog-title">{current.name}</h2>
            <div className="gallery-dialog-controls">
              <button aria-label="Previous example" onClick={() => go(selected - 1)}>←</button>
              <button aria-label="Next example" onClick={() => go(selected + 1)}>→</button>
            </div>
          </div>
        </div>
      </dialog>
    </section>
  );
}
