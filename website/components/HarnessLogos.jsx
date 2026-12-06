const clients = [
  ["Claude Code", "/clients/claude.svg"],
  ["Antigravity", "/harnesses/antigravity.svg"],
  ["ChatGPT", "/clients/chatgpt.svg"],
  ["Cursor", "/harnesses/cursor.svg"],
  ["Codex", "/harnesses/codex.svg"],
  ["OpenCode", "/harnesses/opencode.svg"],
];

export default function HarnessLogos() {
  return (
    <ul className="harness-logos" aria-label="AI clients">
      {clients.map(([label, icon]) => (
        <li key={label}>
          <img src={icon} alt="" width="28" height="28" />
          <span>{label}</span>
        </li>
      ))}
    </ul>
  );
}
