# Working on Open Artifact

Open Artifact lets an AI assistant build an app or presentation that someone can open, use, and share after the conversation ends. The project grew out of using artifacts in Claude Code and wanting that workflow with other clients and models, on a server the owner controls. MCP is the authoring interface. A browser is the interface for the people using the result.

## Follow an artifact through the code

| When working on… | Start here |
| --- | --- |
| A tool call or HTTP request | `src/main.rs` defines routes, `src/mcp.rs` declares MCP tools and resources, and `src/service.rs` handles artifact operations. Keep tool schemas, runtime behavior, and the authoring guide in sync. |
| An artifact build or state change | `scripts/compile.mjs` builds React source using the shipped dependencies. `ui/` holds the editable component catalog. `src/store.rs` manages persistence and version history. `src/sandbox.rs` runs server-side JavaScript actions. |
| What the owner or a guest sees | `web/` contains the library, sharing dialog, viewer, and presentation controls. `web/shell.jsx`, `web/frame.js`, and `web/sdk.jsx` bridge the host page and sandboxed artifact. `src/auth.rs` and `src/oauth.rs` handle authentication and client authorization. |
| Helping an assistant build or test | `skills/build-artifact/` contains the guide and examples available locally and through MCP. `src/preview.rs` creates disposable test copies. `src/review.rs` and `scripts/review-browser.mjs` run interaction checks and return screenshots. |
| Installation or distribution | `scripts/install.sh` and `scripts/install.ps1` are the native entry points. `Dockerfile` builds the service image. `.github/workflows/` tests, packages, and publishes releases and deploys the public sites. |
| Public-facing copy or setup instructions | `website/` is a separate Next.js/Nextra static site with its own package manifest. Edit the homepage in `website/pages/index.jsx`, docs in `website/pages/docs/`, and client setup examples in `website/lib/clients.mjs`. |

## Values that shape changes

- **Respect saved work.** Code versions and live state have different lifetimes. An edit must preserve the owner's data. Check version and revision handling when changing a write path, and exercise an existing artifact after an upgrade.
- **Make sharing understandable.** A connected AI acts as the owner. A named invitation, public link, and owner-only URL grant different access. Use labels that tell people who can open the link and what they can do. Enforce those permissions on the server.
- **Keep artifacts portable and self-hosted.** Builds use the dependencies shipped with the server. Keep the offline build path working and keep private assets and saved state under the owner’s control.
- **Build from the actual project.** When reproducing a design, inspect its components, assets, and styles. Test the main interaction in a disposable artifact copy, reload it when persistence matters, and inspect the rendered result.
- **Make controls usable.** Use meaningful labels, visible focus, sufficient contrast, and layouts that work on a phone. Check the owner and guest views when a change affects both.

## Develop and verify

For server development, install the root dependencies with `npm ci`, build the frontend with `npm run build`, and set local credentials using `.env.example`. With those variables exported, `cargo run --locked` starts the server. Keep real credentials and private artifact data out of commits, screenshots, and test fixtures.

| Change | How to check it |
| --- | --- |
| Server, authoring tools, or viewer | Run `npm run check` at the root for Rust formatting, Clippy, unit tests, and end-to-end evals. Browser setup and prerequisites are in the [contributing guide](website/pages/docs/contributing.mdx). |
| Image, compiler, or shipped dependencies | Run `docker build -t open-artifact:eval .` followed by `npm run eval:container`. This exercises the packaged service with external networking disabled. |
| Homepage or public docs | In `website/`, run `npm ci`, `npm run build`, and `npm test`. The website has a separate build from the artifact viewer. |
| Native installer | Use the installer evals in `evals/` and the matching platform workflow. The Windows check installs the archive, signs in, creates an artifact, and verifies that it survives an upgrade. Keep `website/public/install.sh` in sync with `scripts/install.sh`. |

For a GitHub pull request merge, apply the personal `github-merge-identity` skill at `~/.agents/skills/github-merge-identity/SKILL.md`.
