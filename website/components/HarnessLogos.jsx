const clients = [
  ["ChatGPT", "/clients/chatgpt.svg"],
  ["Codex", "/harnesses/codex.svg"],
  ["OpenCode", "/harnesses/opencode.svg"],
  ["Claude Code", "/clients/claude.svg"],
  ["Cursor", "/harnesses/cursor.svg"],
  ["Antigravity", "/harnesses/antigravity.svg"],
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
