<a href="https://openartifact.sh/"><img src="website/public/brand/openartifact.svg" alt="Open Artifact" width="320"></a>

# Open Artifact

Open Artifact is a self-hosted server for small apps and presentations that you build with an AI assistant. Ask for a design picker, for example, and your assistant can return a link to a working app. Open it, pick a design, and ask your assistant to use your saved choice in the next revision. The app and its data stay on your server after the chat ends.

The assistant connects through the Model Context Protocol (MCP). People you share an artifact with only need a browser.

[Website and examples](https://openartifact.sh/#examples) · [Documentation](https://openartifact.sh/docs/) · [Releases](https://github.com/dusanstanojeviccs/open-artifact/releases)

## Run your server

Use the same [install.sh](https://install.openartifact.sh/install.sh) on all three platforms. Choose the command for your shell and run it as your regular user.

**Bash** on Linux, macOS, or Windows x64 with Git Bash:

```sh
curl -fsSL https://install.openartifact.sh/install.sh | bash
```

**PowerShell** on Windows x64:

```powershell
& ([scriptblock]::Create((Invoke-RestMethod 'https://install.openartifact.sh/install.sh')))
```

The installer downloads a prebuilt release, asks for an admin username and password, and sets up a background service. The minimum password length is six characters. We recommend at least 12. Open **http://localhost:3000** to sign in.

For Docker, mount a volume at `/data` so your work survives container replacement. To connect a web-based AI client or share outside your machine, give the server a publicly reachable HTTPS address. The Railway guide walks through hosting, persistent storage, and the public URL.

[Local installation and upgrades](https://openartifact.sh/docs/local/) · [Docker quickstart](https://openartifact.sh/docs/quickstart/) · [Deploy on Railway](https://openartifact.sh/docs/railway/)

## Connect your AI and build an artifact

1. Add a **Streamable HTTP** MCP server to your client. For a desktop client on the same machine, use `http://localhost:3000/mcp`. For Claude web or ChatGPT, use your server’s public HTTPS URL followed by `/mcp`.
2. Connect, sign in with your Open Artifact account, and approve access. The connected assistant has owner access. The connection guide includes instructions for Codex, Claude, Cursor, OpenCode, and supported web clients.
3. Ask the assistant to use the building guide. It can read it through the MCP tool `get_building_skill`, or you can install the `build-artifact` skill locally. It can test controls, inspect screenshots, and check saved state in a disposable copy.

> Use this project’s logo and styles to build a design picker with three options. Let me save a favorite. Test that my choice survives a reload and show me the screenshot.

[Connect a client or install the skill](https://openartifact.sh/docs/connect/) · [Artifact examples](https://openartifact.sh/docs/examples/)

## Share your work

Your library holds apps and presentations. The owner can revise code, manage access, or export an artifact. Invite named recipients with individual access codes, or enable a public link. Choose whether recipients can view or interact, and revoke access when you need to. **Anyone with access can read the artifact’s entire saved state.** Copying the owner-only link does not grant access.

[Sharing and export](https://openartifact.sh/docs/using-artifacts/) · [Storage, versions, and isolation](https://openartifact.sh/docs/how-it-works/)

## Why I’m making this

I like artifacts in Claude Code because I can work with what the AI made and show it to someone else. I’m building Open Artifact so I can do the same with other models and clients, and host the apps myself.

## Contribute

The repository guide maps the server, viewer, authoring skill, installers, and public website to their source files and tests. The contributing guide covers prerequisites and running the project locally.

[Repository guide](AGENTS.md) · [Contributing](https://openartifact.sh/docs/contributing/) · [Report an issue](https://github.com/dusanstanojeviccs/open-artifact/issues/new/choose) · [MIT license](LICENSE)
