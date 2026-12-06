<a href="https://openartifact.sh"><img src="website/public/readme-banner.svg" alt="Open Artifact — Small apps to use and share." width="1200" /></a>

<p align="center">
  <a href="https://openartifact.sh"><strong>Website</strong></a> ·
  <a href="https://openartifact.sh/docs/">Documentation</a> ·
  <a href="https://openartifact.sh/docs/quickstart/">Quickstart</a> ·
  <a href="https://openartifact.sh/docs/examples/">Examples</a> ·
  <a href="LICENSE">MIT license</a>
</p>

Open Artifact is an open-source server for small apps created by AI. These apps are called artifacts. They can be project boards, design pickers, presentations, or tools for working with data.

Your AI creates an app through MCP and returns a link. You can use the app, save changes, and share it with other people. For example, you can compare designs, record a choice, and let your AI read that feedback for the next version. The app and its saved work stay available after the conversation.

Each artifact has its own SQLite database, assets, and code versions. React, Tailwind, Lucide, and 56 editable shadcn components ship locally with the server. Invite people with individual access codes, or let anyone open a public link. Choose whether they can view or interact, and revoke access at any time.

## Why I’m making this

I like artifacts in Claude Code because I can work with what the AI made and show it to someone else. I’m building Open Artifact so I can do the same with other models and clients, and host the apps myself.

Connect through MCP from Claude, Codex, Cursor, OpenCode, or another compatible client.

## Running the server

**Local install**

On Linux or macOS, run this in your terminal.

```sh
curl -fsSL https://install.openartifact.sh/install.sh | bash
```

On Windows x64, download and run the native installer from PowerShell:

```powershell
$installer = Join-Path $env:TEMP "open-artifact-install.ps1"
Invoke-WebRequest https://install.openartifact.sh/install.ps1 -OutFile $installer
powershell -NoProfile -ExecutionPolicy Bypass -File $installer
```

Both installers download a precompiled release with Node, React, Tailwind, and the supported UI packages. Choose an admin username and password when prompted. On Linux and macOS, the installer saves your settings in `~/.config/open-artifact/config.json`. On Windows, it uses `%LOCALAPPDATA%\Open Artifact\config.json`. Linux uses a systemd service. macOS and Windows start the server at sign-in. By default, the server accepts local connections only.

**Docker**

Choose your username and replace the password below. The minimum is 6 characters. We recommend 12 or more.

```sh
docker run -d --name open-artifact \
  -p 127.0.0.1:3000:3000 \
  -e ARTIFACT_USERNAME=admin \
  -e ARTIFACT_PASSWORD='choose-a-long-password' \
  -v open-artifact-data:/data \
  --restart unless-stopped \
  dusanstanojeviccs/open-artifact:latest
```

Open **http://localhost:3000**. Docker accepts connections through its network; this command exposes the port only on your computer. The named volume keeps your artifacts when the container is replaced. Release images are built for amd64 and arm64; the release workflow signs their digests with Cosign and attaches build provenance and an SBOM.

[Local installation](https://openartifact.sh/docs/local/) · [Docker & signature verification](https://openartifact.sh/docs/quickstart/) · [Railway tutorial](https://openartifact.sh/docs/railway/)

**Configuration**

CLI flags override environment variables, which override a JSON config file. Configure outside access, data location, login, and size limits. Code, assets, and each artifact’s SQLite database live under the data directory. Defaults: 256 MiB per artifact, 16 MiB per asset.

```sh
open-artifact service status
# Stop the background service before running in the foreground:
open-artifact service stop
open-artifact --config ~/.config/open-artifact/config.json \
  --port 3001 --public-url http://localhost:3001
```

[All settings and examples](https://openartifact.sh/docs/configuration/)

## Find and share your work

The library lists your apps and presentations. Search by name or type, and pin the ones you use often. Pins survive restarts.

A built-in presentation type provides slide navigation, keyboard shortcuts, an overview, shared notes, and fullscreen. Your AI supplies the slides. Custom apps keep their editable React and shadcn components.

## Connecting an AI client

Add a **Streamable HTTP MCP** server in your client with URL `http://localhost:3000/mcp` (or your public HTTPS address plus `/mcp`). Connect, sign in in the browser, and approve access. Follow the client’s prompt if it asks you to paste a callback URL. No API key is needed.

For Codex over SSH, add the server and run `codex mcp login open-artifact --no-browser` on the SSH host if sign-in is pending. Open the printed link on your laptop. [Complete the callback over SSH](https://openartifact.sh/docs/connect/#codex-over-ssh).

For clients that launch a local process, run `~/.local/bin/open-artifact login` once, then use `~/.local/bin/open-artifact mcp` as the MCP command. Both accept a hosted server URL as an argument. You can disconnect clients from the artifact library.

A cloud-hosted client needs a public HTTPS address. Connected AI clients have owner access to all artifacts. Your AI can read the complete building guide with `get_building_skill`. The connection guide also has local skill installation steps for each client.

[Client configuration and troubleshooting](https://openartifact.sh/docs/connect/)

## Example requests

> “Build a studio workspace with Overview, Projects, and People pages. Let me check off tasks and save the changes.”

> “Show me three UI directions for this website. Let me choose one and save feedback for the next iteration.”

> “Turn these notes into a three-slide presentation using the built-in presentation type.”

[See real artifact screenshots](https://openartifact.sh/#examples)

## Code structure

| Folder | What lives there |
| --- | --- |
| `src/` | Rust server, MCP, authentication, SQLite, and bounded action runtime |
| `web/` | Artifact library, viewer, sandbox, and React SDK |
| `ui/` | Vendored, editable shadcn source and local theme |
| `skills/` | The authoring guide shipped with the MCP server |
| `evals/` | Protocol, browser, isolation, and offline-container checks |
| `website/` | Independent Next.js/Nextra static website and all public documentation |

Artifacts have separate files and databases. Frontends use sandboxed iframes; actions run in a restricted JavaScript runtime. Anyone with access can read an artifact’s entire saved state, including through a public link. Only the owner can change code and manage sharing. This is a single-owner server, not public multi-tenant code hosting.

[How MCP, state, versions, and isolation work](https://openartifact.sh/docs/how-it-works/)

## Development

The contributing guide covers local development, tests, and pull requests. Bugs and feature requests are tracked on GitHub.

[Contributing](https://openartifact.sh/docs/contributing/) · [Open an issue](https://github.com/dusanstanojeviccs/open-artifact/issues/new/choose)

Run `npm run check` for the server checks. In `website/`, run `npm ci`, `npm run build`, and `npm run preview` to open the compiled site at **http://localhost:3100**.

Licensed under [MIT](LICENSE).
