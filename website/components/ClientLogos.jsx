export default function ClientLogos() {
  return (
    <section className="client-section section-pad" aria-label="AI clients">
      <div className="client-caption">
        <span>AI clients</span>
        <a href="/docs/connect/">
          MCP connection settings <span aria-hidden="true">↗</span>
        </a>
      </div>
      <div className="client-logos">
        <a href="https://claude.com/" aria-label="Claude">
          <img src="/clients/claude.svg" width="124" height="28" alt="Claude" />
        </a>
        <a
          href="https://openai.com/codex/"
          aria-label="Codex"
          className="codex-logo"
        >
          <img src="/clients/codex.svg" width="29" height="29" alt="" />
          <span>Codex</span>
        </a>
        <a href="https://cursor.com/" aria-label="Cursor">
          <img src="/clients/cursor.svg" width="128" height="31" alt="Cursor" />
        </a>
        <a href="https://opencode.ai/" aria-label="OpenCode">
          <img
            src="/clients/opencode.svg"
            width="133"
            height="24"
            alt="OpenCode"
          />
        </a>
      </div>
    </section>
  );
}
