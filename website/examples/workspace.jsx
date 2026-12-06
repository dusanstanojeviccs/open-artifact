import { useState } from "react";
import { useArtifact, useQueryParam } from "@artifact/sdk";
import {
  LayoutDashboard,
  Columns3,
  Users,
  ArrowUpRight,
  Check,
  Layers,
} from "lucide-react";

const views = [
  ["overview", "Overview", LayoutDashboard],
  ["projects", "Projects", Columns3],
  ["people", "People", Users],
];
const people = [
  {
    name: "Avery Chen",
    initials: "AC",
    role: "Product design",
    color: "#e5c4ad",
    hours: 24,
  },
  {
    name: "Sam Rivera",
    initials: "SR",
    role: "Engineering",
    color: "#d3dfc5",
    hours: 30,
  },
  {
    name: "Alex Morgan",
    initials: "AM",
    role: "Brand design",
    color: "#d5d7e8",
    hours: 20,
  },
  {
    name: "Jordan Park",
    initials: "JP",
    role: "Research",
    color: "#ece0b9",
    hours: 16,
  },
];
export default function App() {
  const { state, action, actor, can_edit } = useArtifact();
  const [query, setPage] = useQueryParam("page", "overview");
  const page = views.some(([id]) => id === query) ? query : "overview";
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const completed = state.tasks.filter((t) => t.done).length;
  async function toggle(id) {
    setBusy(true);
    setError("");
    try {
      await action("toggle_task", { id });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="work-app">
      <aside className="work-sidebar">
        <div className="work-brand">
          <Layers size={23} strokeWidth={1.6} /> fieldwork<span>®</span>
        </div>
        <div className="workspace-name">
          <span className="studio-monogram">S</span>
          <span>
            Studio workspace<small>Sample project</small>
          </span>
        </div>
        <nav aria-label="Application pages">
          {views.map(([id, label, Icon]) => (
            <button
              key={id}
              aria-current={page === id ? "page" : undefined}
              onClick={() => setPage(id)}
            >
              <Icon size={17} />
              {label}
            </button>
          ))}
        </nav>
        <div className="sidebar-project">
          <small>WORK IN PROGRESS</small>
          <span>
            <i /> Form & Field
          </span>
          <span>
            <i /> Studio website
          </span>
          <span>
            <i /> Research library
          </span>
        </div>
        <div className="workspace-person">
          <span className="person-avatar">D</span>
          <span>
            {actor.name}
            <small>Workspace owner</small>
          </span>
        </div>
      </aside>
      <div className="work-content">
        <header className="work-topbar">
          <span>
            Workspace <span>/</span> {views.find(([id]) => id === page)[1]}
          </span>
          <span className="sample-label">Sample data</span>
        </header>
        <div className="work-body">
          <div className="work-heading">
            <div>
              <p className="eyebrow">STUDIO / DECEMBER 2026</p>
              <h1>
                {page === "overview"
                  ? "A little more focus."
                  : page === "projects"
                    ? "Projects in motion."
                    : "Good work, together."}
              </h1>
              <p>
                {page === "overview"
                  ? "Your projects, people, and the work ahead."
                  : page === "projects"
                    ? "Three projects. One place to keep things moving."
                    : "A small team with room to do their best work."}
              </p>
            </div>
            <div className="avatar-stack">
              {people.map((p) => (
                <span key={p.initials} style={{ background: p.color }}>
                  {p.initials}
                </span>
              ))}
            </div>
          </div>
          {page === "overview" && (
            <>
              <div className="work-summary">
                <div>
                  <span>Active projects</span>
                  <strong>03</strong>
                  <small>Across the studio</small>
                </div>
                <div>
                  <span>Tasks complete</span>
                  <strong>
                    {String(completed).padStart(2, "0")}
                    <em> / {state.tasks.length}</em>
                  </strong>
                  <small>Saved to this workspace</small>
                </div>
                <div>
                  <span>Team capacity</span>
                  <strong>
                    70<em> hrs</em>
                  </strong>
                  <small>Available this week</small>
                </div>
              </div>
              <button
                className="featured-project"
                onClick={() => setPage("projects")}
              >
                <div>
                  <span>FEATURED PROJECT · BRAND & DIGITAL</span>
                  <h2>Form & Field</h2>
                  <p>A new identity for a slower kind of living.</p>
                  <span className="project-link">
                    View project <ArrowUpRight size={16} />
                  </span>
                </div>
                <div className="field-graphic" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                  <i />
                </div>
              </button>
              <div className="work-bottom-grid">
                <section className="work-tasks">
                  <h2>
                    Up next{" "}
                    <span>{state.tasks.length - completed} remaining</span>
                  </h2>
                  {state.tasks.slice(0, 3).map((t) => (
                    <label key={t.id} className="task-row">
                      <input
                        type="checkbox"
                        checked={t.done}
                        disabled={!can_edit || busy}
                        onChange={() => toggle(t.id)}
                      />
                      <span>
                        {t.title}
                        <small>{t.project}</small>
                      </span>
                      <time>{t.due}</time>
                    </label>
                  ))}
                </section>
                <section className="work-activity">
                  <h2>This week</h2>
                  <div
                    className="week-chart"
                    aria-label="Planned hours: Monday 16, Tuesday 20, Wednesday 24, Thursday 18, Friday 12"
                  >
                    {[16, 20, 24, 18, 12].map((n, i) => (
                      <div key={i}>
                        <span style={{ height: n * 3 }} />
                        <small>{["M", "T", "W", "T", "F"][i]}</small>
                      </div>
                    ))}
                  </div>
                  <p>
                    90 planned hours <span>/ 160 available</span>
                  </p>
                </section>
              </div>
            </>
          )}
          {page === "projects" && (
            <>
              <div className="project-board">
                {["Form & Field", "Studio website", "Research library"].map(
                  (name, i) => (
                    <section key={name}>
                      <div className={`project-tile tile-${i}`}>
                        <span>0{i + 1}</span>
                        <strong>{["f / f", "Studio.", "Aa"][i]}</strong>
                        <small>
                          {
                            ["BRAND & DIGITAL", "DESIGN & BUILD", "DISCOVERY"][
                              i
                            ]
                          }
                        </small>
                      </div>
                      <h2>{name}</h2>
                      <p>
                        {
                          [
                            "A considered identity, from first sketch to launch.",
                            "A new home for the work we love.",
                            "What we know. What we want to find out.",
                          ][i]
                        }
                      </p>
                      <div className="project-progress">
                        <span style={{ width: `${[65, 40, 25][i]}%` }} />
                      </div>
                      <small>
                        {
                          [
                            "In design · Due Dec 18",
                            "In development · Due Jan 08",
                            "In research · Due Jan 15",
                          ][i]
                        }
                      </small>
                    </section>
                  ),
                )}
              </div>
              <section className="project-task-list">
                <h2>
                  Project tasks{" "}
                  <span>
                    {completed} of {state.tasks.length} complete
                  </span>
                </h2>
                {state.tasks.map((t) => (
                  <label key={t.id} className="task-row">
                    <input
                      type="checkbox"
                      checked={t.done}
                      disabled={!can_edit || busy}
                      onChange={() => toggle(t.id)}
                    />
                    <span>{t.title}</span>
                    <small>{t.project}</small>
                    <time>{t.due}</time>
                  </label>
                ))}
              </section>
            </>
          )}
          {page === "people" && (
            <>
              <div className="people-intro">
                <span className="team-monogram">4</span>
                <div>
                  <h2>Small team. Shared direction.</h2>
                  <p>
                    Designers, builders, and curious people.
                    <br />
                    Planning for a 40-hour week, with space left for the
                    unexpected.
                  </p>
                </div>
              </div>
              <div className="people-table">
                <div className="people-table-head">
                  <span>Team member</span>
                  <span>Focus</span>
                  <span>Weekly allocation</span>
                </div>
                {people.map((p) => (
                  <div className="people-table-row" key={p.initials}>
                    <span>
                      <i style={{ background: p.color }}>{p.initials}</i>
                      <strong>
                        {p.name}
                        <small>{p.role}</small>
                      </strong>
                    </span>
                    <span>
                      {p.initials === "SR"
                        ? "Studio website"
                        : p.initials === "JP"
                          ? "Research library"
                          : "Form & Field"}
                    </span>
                    <div>
                      <span>
                        {p.hours} <small>/ 40 hours</small>
                      </span>
                      <div className="project-progress">
                        <span style={{ width: `${(p.hours / 40) * 100}%` }} />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <p className="people-footnote">
                Allocation is sample planning data. Task changes are saved in
                this artifact.
              </p>
            </>
          )}
          {error && (
            <p role="alert" className="artifact-error">
              {error}
            </p>
          )}
          <footer className="work-footer">
            <span>Fieldwork / a sample app built with Open Artifact</span>
            <span>
              <Check size={12} /> Changes saved on your server
            </span>
          </footer>
        </div>
      </div>
    </main>
  );
}
