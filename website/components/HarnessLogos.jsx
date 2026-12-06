import { CLIENTS } from "../lib/clients.mjs";

export default function HarnessLogos() {
  return (
    <ul className="harness-logos" aria-label="AI clients">
      {CLIENTS.filter((client) => client.id !== "other").map((client) => (
        <li key={client.id}>
          <img src={client.icon} alt="" width="28" height="28" />
          <span>{client.id === "claude" ? "Claude Code" : client.label}</span>
        </li>
      ))}
    </ul>
  );
}
