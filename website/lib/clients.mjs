export const CLIENTS = [
  { id: "claude", label: "Claude", icon: "/clients/claude.svg" },
  { id: "cursor", label: "Cursor", icon: "/harnesses/cursor.svg" },
  { id: "codex", label: "Codex", icon: "/harnesses/codex.svg" },
  { id: "opencode", label: "OpenCode", icon: "/harnesses/opencode.svg" },
  { id: "other", label: "Other", icon: "/harnesses/mcp.svg" },
];

export const SKILL_FILES = [
  "references/example.md",
  "references/components.md",
  "SKILL.md",
];
export const SKILL_BASE =
  "https://raw.githubusercontent.com/dusanstanojeviccs/open-artifact/main/skills/build-artifact";
export const CURSOR_TERMINAL_COMMAND = `cursor-agent mcp enable open-artifact
cursor-agent mcp login open-artifact
cursor-agent mcp list-tools open-artifact`;
export const SKILL_DIRECTORIES = {
  claude: ".claude/skills/build-artifact",
  cursor: ".cursor/skills/build-artifact",
  codex: ".agents/skills/build-artifact",
  opencode: ".opencode/skills/build-artifact",
};

export function skillCommand(client) {
  const dir = SKILL_DIRECTORIES[client];
  if (!dir) return null;
  return `artifact_skill_dir="${dir}"
artifact_skill_url="${SKILL_BASE}"
mkdir -p "$artifact_skill_dir/references" &&
${SKILL_FILES.map((file) => `curl -fsSL "$artifact_skill_url/${file}" -o "$artifact_skill_dir/${file}"`).join(" &&\n")}`;
}

export function clientSetup(client, origin = "http://localhost:3000") {
  const url = `${origin.replace(/\/$/, "")}/mcp`;
  switch (client) {
    case "claude":
      return {
        label: "Claude Code",
        code: `claude mcp add --transport http --scope user open-artifact ${url}\nclaude mcp login open-artifact\nclaude mcp get open-artifact`,
        note: "Run in your terminal with Claude Code installed. Sign in with your Open Artifact login when the browser opens. The last command checks the connection.",
      };
    case "cursor":
      return {
        label: "Cursor configuration",
        file: ".cursor/mcp.json",
        code: JSON.stringify(
          { mcpServers: { "open-artifact": { url } } },
          null,
          2,
        ),
        note: "Merge this into .cursor/mcp.json in your project. Open Cursor Settings → Tools & MCP, enable open-artifact, and connect to sign in.",
      };
    case "codex":
      return {
        label: "Codex",
        code: `codex mcp add open-artifact --url ${url}\ncodex mcp list`,
        note: "Run in your terminal with Codex installed. Complete browser sign-in when prompted. If authentication is still needed, run codex mcp login open-artifact. The CLI and IDE extension share this configuration.",
      };
    case "opencode":
      return {
        label: "OpenCode",
        code: `opencode mcp add open-artifact --url ${url}\nopencode mcp auth open-artifact\nopencode mcp list`,
        note: "Run from your project with OpenCode installed. Sign in with your Open Artifact login when the browser opens, then check that the server is connected.",
      };
    default:
      return {
        label: "MCP URL",
        code: url,
        note: "Add a Streamable HTTP MCP server with this URL and browser authentication. A client running in the cloud needs your server’s public HTTPS URL.",
      };
  }
}
