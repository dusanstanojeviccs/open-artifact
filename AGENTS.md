# Working on Open Artifact

Open Artifact lets an AI assistant build an app or presentation that someone can open, use, and share after the conversation ends. The project grew out of using artifacts in Claude Code and wanting that workflow with other clients and models, on a server the owner controls. MCP is the authoring interface. A browser is the interface for the people using the result.

## Follow an artifact through the code

| When working on… | Start here |
| --- | --- |
| A tool call or HTTP request | `src/main.rs` defines routes, `src/mcp.rs` declares MCP tools and resources, and `src/service.rs` handles artifact operations. Keep tool schemas, runtime behavior, and the authoring guide in sync. |
| An artifact build or state change | `scripts/compile.mjs` builds React source using the shipped dependencies. `ui/` holds the editable component catalog. `src/store.rs` manages persistence and version history. `src/sandbox.rs` runs server-side JavaScript actions. |
| What the owner or a guest sees | `web/` contains the library, sharing dialog, viewer, and presentation controls. `web/shell.jsx`, `web/frame.js`, and `web/sdk.jsx` bridge the host page and sandboxed artifact. `src/auth.rs` and `src/oauth.rs` handle authentication and client authorization. |
| Helping an assistant build or test | `skills/build-artifact/` contains the guide and examples available locally and through MCP. `src/preview.rs` creates disposable test copies. `src/review.rs` and `scripts/review-browser.mjs` run interaction checks and return screenshots. |
| Installation or distribution | `scripts/install.sh` is the shared Bash and PowerShell installer. `Dockerfile` builds the service image. `.github/workflows/` tests, packages, and publishes releases and deploys the public sites. |
| Public-facing copy or setup instructions | `website/` is a separate Next.js/Nextra static site with its own package manifest. Edit the homepage in `website/pages/index.jsx`, docs in `website/pages/docs/`, and client setup examples in `website/lib/clients.mjs`. |

## Live state and concurrent actions

Browser viewers receive committed state through the host WebSocket in `src/live.rs`. Artifact code consumes snapshots through `useArtifact()`. MCP clients use `subscribe_artifact_state` with a version/revision cursor. When adding a write path, signal the store's per-artifact channel after SQLite commit. Keep authorization scoped to the current viewer and store, including disposable preview stores. Never broadcast action logs or a writer's credentials. Subscription wakeups can coalesce. Read the authoritative state and both counters together, and retain version/revision preconditions and idempotent retry receipts on writes.

## Adding an artifact template

Add a directory under `src/templates/<id>/`. The server discovers these directories at build time and embeds them in its binary. Use `todo/manifest.json` as a working example. Give the manifest a matching ID, positive integer version, name, description, engine, object input schema, valid example, interaction instructions and a map of actions. Bump the template version when changing its contract or implementation.

Style app templates with the shipped shadcn components and semantic colors from `ui/theme.css`. Start with the content and its editing controls. The viewer already displays the artifact title. Omit duplicate app titles, logos and branded navigation bars. Keep navigation that serves the content, such as a document outline.

For the `app` engine, provide `App.jsx` and optional `style.css`. Initial state defaults to the validated input object. An optional `initialize.js` can return the initial state from `input` using the same sandbox as actions. For each action, supply its description and input schema in the manifest and its function body in `actions/<name>.js`. The browser SDK and MCP clients invoke the same stored action. The `presentation` engine takes structured slides and uses the built-in player. Creating an artifact snapshots its template version and generated code. Later template changes apply to new artifacts.

When adding an app template, follow the `document` or `kanban` directory and use a stable ID and the existing `app` engine. The ID becomes the searchable artifact type. No Rust enum, MCP tool or registry entry is needed for each template. Reserve `app` for custom apps. Old decks and template-created decks share the `presentation` type.

1. Define the structured input and include an example an agent can use verbatim as `data`. Validate required fields, item sizes and supported values in the manifest. In `interaction`, name the tools for reading and editing and explain which values to take from current state.
2. Give stateful items stable IDs. Implement mutations as sandboxed actions returning the next state. Use the same named actions from React and MCP. Honor the SDK's `can_edit` flag, handle action errors and keep each instance's state independent. In the sandboxed iframe, bind save buttons and Enter keys directly to actions; browsers block native form submissions.
3. Rebuild the server. Call `list_artifact_templates`, inspect `get_artifact_template`, and pass the example to `create_artifact_from_template`. Read the new artifact with `get_artifact`. Exercise actions using its current version and revision and a UUID request ID. For presentations, publish revised slides with `update_artifact`.
4. Verify `list_artifacts({"artifact_type":"kanban"})` finds the new instance. Supply `query` to narrow by title or UUID as well. Each result has `artifact_type` for the template identity and `kind` for the rendering engine. Custom apps, including older ones, have `artifact_type: "app"`.
5. Add an end-to-end case for the new template's main workflow to `evals/system.test.mjs`. Exercise the browser on a disposable copy with `open_artifact_test`, reload to verify saved edits, then close it with `close_artifact_test`. Run the root checks below. The registry unit test also instantiates every bundled example and validates its actions.

The document template stores ordered sections and pages. Page bodies are MDX source. Render the parsed syntax tree with the supported component map. Keep executable expressions as text. Content updates require the saved page version. The kanban template stores ordered columns, cards and checklist items with stable IDs. A move preserves the record and its children. The browser and MCP mutate these records through the same actions.

The website showcase pairs one reproduction prompt and app per registered template in `website/examples/template-showcase.mjs`. After building the server, run `npm --prefix website run capture:templates` to create the examples through MCP on a disposable instance and capture desktop and mobile screenshots. Commit the images in `website/public/screenshots/` alongside fixture changes. The showcase serves these static images. Browser workflows for the generated artifacts run in the system eval.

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
