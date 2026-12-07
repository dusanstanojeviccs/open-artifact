import Link from "next/link";
import PageMetadata from "../components/PageMetadata";
import SiteFooter from "../components/SiteFooter";
import SiteHeader from "../components/SiteHeader";

export default function Features() {
  return (
    <div className="landing features">
      <PageMetadata
        title="Private artifacts, team sharing and AI collaboration — Open Artifact"
        description="Build private, SQLite-backed apps on your own server. Share them with teammates and let your AI read decisions and update the same app through MCP."
        path="/features/"
      />
      <SiteHeader />
      <main id="main" className="page-frame">
        <header className="feature-intro section-pad">
          <h1>Apps your team and AI can use together</h1>
          <p>Ask your assistant to build a launch board. Your team can open it in a browser, check off work, and leave the board ready for the next person. When you ask your assistant what still needs doing, it can read the board itself.</p>
          <picture>
            <source media="(max-width: 600px)" srcSet="/screenshots/launch-board-mobile.png" width="390" height="720" />
            <img src="/screenshots/launch-board-desktop.png" width="1200" height="724" alt="A small press tracks its first edition on a kanban board, with production checklists on each card." />
          </picture>
        </header>
        <section id="your-apps-to-keep" className="feature-detail section-pad">
          <h2>Your apps are yours to keep</h2>
          <div>
            <p>Once your AI builds an app, you can run it on your own computer for as long as you like. Open Artifact is open source, and your copy holds the app’s code, assets, and saved data. If the company behind your AI assistant changes its plans or shuts down, your team can still open the launch board and use it.</p>
            <Link href="/docs/using-artifacts/#export-an-artifact">Export your app’s source and saved data</Link>
          </div>
        </section>
        <section className="feature-detail section-pad">
          <h2>Keep artifacts private on your server</h2>
          <div>
            <p>New artifacts start in your private library. Your owner login opens the app, and the AI client you authorize can work on it as the owner. The owner URL alone grants no access. You can draft a board, upload artwork, and try out the workflow before inviting the team.</p>
            <Link href="/docs/local/">Set up your own server</Link>
          </div>
        </section>
        <section className="feature-detail section-pad">
          <h2>Share a working app or a read-only view</h2>
          <div>
            <p>Give the production editor a named invitation with <strong>Can interact</strong> so they can tick off proofs. Give a reviewer <strong>Can view</strong> so they can follow progress. Each invitation link carries its recipient’s permissions. You can change those permissions or revoke the link from the sharing dialog.</p>
            <p>For a wider audience, turn on a public link. Anyone with that link can open the artifact without signing in. Public access starts as view-only.</p>
            <Link href="/docs/using-artifacts/#share-an-artifact">Manage invitations and public links</Link>
          </div>
        </section>
        <section className="feature-detail section-pad">
          <h2>Keep teammates in sync</h2>
          <div>
            <p>When the editor moves a card to Shipped, the server saves the move and sends the updated board to open browsers. A teammate opening the link tomorrow sees that same saved board. If two edits start from the same revision, a stale write is rejected so the editor can review the latest change.</p>
            <Link href="/showcase/">Explore the launch board and other templates</Link>
          </div>
        </section>
        <section className="feature-detail section-pad">
          <h2>Give your AI access to a SQLite-backed app</h2>
          <div>
            <p>Open Artifact stores app state in SQLite on your server. Through the Model Context Protocol (MCP), your assistant can read that state, wait for a saved change, and run the same actions people use in the browser. Ask it to move a card and the move appears on the team’s board. Ask it to redesign the board and the saved cards carry over to the new layout.</p>
            <Link href="/docs/how-it-works/">See how storage, actions, and MCP work</Link>
          </div>
        </section>
        <section className="feature-detail section-pad">
          <h2>Hand decisions back to your assistant</h2>
          <div>
            <p>For a design review, ask your AI to put three cover options in an artifact with a choice and a feedback field. A reviewer can pick a cover and save a note about the lettering. Back in the conversation, ask “Which cover did we choose, and what needs changing?” Your assistant can read the decision and use it to prepare the next version.</p>
            <Link href="/docs/examples/">See the design review example</Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
