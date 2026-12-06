import Head from "next/head";
import Link from "next/link";
import { useState } from "react";
import Brand, { Mark, GithubIcon } from "../components/Brand";
import ArtifactGallery from "../components/ArtifactGallery";
import ClientLogos from "../components/ClientLogos";
import CopyCode from "../components/CopyCode";
import {
  DOCKER_COMMAND,
  LOCAL_COMMAND,
  RAILWAY_COMMAND,
  REPO,
} from "../lib/site";

function Arrow({ diagonal = false }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d={diagonal ? "M4 12 12 4M4 4h8v8" : "M2 8h11M8 3l5 5-5 5"}
        stroke="currentColor"
        strokeWidth="1.3"
      />
    </svg>
  );
}

export default function Home() {
  const [menu, setMenu] = useState(false);
  const [install, setInstall] = useState("docker");
  return (
    <div className="landing">
      <Head>
        <title>Open Artifact — Artifacts For all Agents</title>
        <meta
          name="description"
          content="An artifact is anything an AI makes for you that you'd put in front of someone: a design, a deck, a document, a dashboard, or a small interactive tool."
        />
        <link rel="canonical" href="https://openartifact.sh/" />
        <meta
          property="og:title"
          content="Open Artifact — Artifacts For all Agents"
        />
        <meta
          property="og:description"
          content="An artifact is anything an AI makes for you that you'd put in front of someone: a design, a deck, a document, a dashboard, or a small interactive tool."
        />
        <meta property="og:url" content="https://openartifact.sh/" />
        <meta property="og:type" content="website" />
        <meta
          property="og:image"
          content="https://openartifact.sh/social.png"
        />
        <meta name="twitter:card" content="summary_large_image" />
      </Head>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="site-header">
        <div className="nav-wrap">
          <Link href="/" aria-label="Open Artifact home">
            <Brand />
          </Link>
          <button
            className="mobile-menu"
            aria-expanded={menu}
            aria-controls="main-nav"
            onClick={() => setMenu(!menu)}
          >
            {menu ? "Close" : "Menu"}
            <span aria-hidden="true">{menu ? "−" : "+"}</span>
          </button>
          <nav
            id="main-nav"
            aria-label="Main navigation"
            className={menu ? "nav-links is-open" : "nav-links"}
          >
            <a href="#examples" onClick={() => setMenu(false)}>
              Examples
            </a>
            <Link href="/docs/">Documentation</Link>
            <a className="github-link" href={REPO}>
              <GithubIcon />
              GitHub
              <Arrow diagonal />
            </a>
            <Link href="/docs/quickstart/">Setup</Link>
          </nav>
        </div>
      </header>
      <main id="main" className="page-frame">
        <section className="hero section-pad">
          <div className="hero-topline">
            <span className="mono">
              <span className="bracket-mark" aria-hidden="true">
                [↗]
              </span>{" "}
              Open-source artifact server
            </span>
            <a href={`${REPO}/blob/main/LICENSE`} className="mono">
              Open source / MIT
              <Arrow diagonal />
            </a>
          </div>
          <div className="hero-layout">
            <h1>
              Artifacts
              <br />
              <span>For all Agents</span>
            </h1>
            <div className="hero-aside">
              <p>
                An artifact is anything an AI makes for you that you'd put in
                front of someone: a design, a deck, a document, a dashboard, or
                a small interactive tool.
              </p>
            </div>
          </div>
          <ArtifactGallery />
        </section>
        <ClientLogos />
        <section
          className="setup-section"
          id="start"
          aria-labelledby="setup-title"
        >
          <div className="section-heading section-pad">
            <div>
              <span className="section-index mono">Setup</span>
              <h2 id="setup-title">Running the server</h2>
            </div>
            <p>
              The server runs on your computer or a hosting service. Your AI
              connects to it through MCP.
            </p>
          </div>
          <div className="setup-row section-pad">
            <div className="setup-copy">
              <span className="step-index mono">Step 1</span>
              <h3>Host the server</h3>
              <p>
                Run it on your computer or on Railway. Everything needed to
                build artifacts is included.
              </p>
              <Link
                className="text-link"
                href={
                  {
                    docker: "/docs/quickstart/",
                    local: "/docs/local/",
                    railway: "/docs/railway/",
                  }[install]
                }
              >
                Setup instructions
                <Arrow diagonal />
              </Link>
            </div>
            <div className="install-detail">
              <CopyCode
                code={
                  {
                    docker: DOCKER_COMMAND,
                    local: LOCAL_COMMAND,
                    railway: RAILWAY_COMMAND,
                  }[install]
                }
                label={
                  { docker: "Docker", local: "Local", railway: "Railway" }[
                    install
                  ]
                }
                tabs={[
                  { id: "docker", label: "Docker" },
                  { id: "local", label: "Local" },
                  { id: "railway", label: "Railway" },
                ]}
                activeTab={install}
                onTabChange={setInstall}
              />
              <p className="setup-note">
                {install === "docker" ? (
                  <>
                    Choose your username and a password of at least 12
                    characters. Open{" "}
                    <a href="http://localhost:3000">localhost:3000</a> and sign
                    in.
                  </>
                ) : install === "local" ? (
                  <>
                    Linux and macOS. Choose your login when asked, then open{" "}
                    <a href="http://localhost:3000">localhost:3000</a>. The
                    server runs in the background.
                  </>
                ) : (
                  <>
                    Choose your login before running. This creates a project,
                    uses its production environment, adds persistent storage and
                    deploys. Open the Railway address to sign in.
                  </>
                )}
              </p>
            </div>
          </div>
          <div className="setup-row connection-row section-pad">
            <div className="setup-copy">
              <span className="step-index mono">Step 2</span>
              <h3>Connect an AI client</h3>
              <p>
                Add the MCP URL to your AI client. Sign in in the browser and
                approve the connection. If your client asks for a code, paste it
                back into the terminal.
              </p>
              <Link className="text-link" href="/docs/connect/">
                Connection settings
                <Arrow diagonal />
              </Link>
            </div>
            <div className="connect-detail">
              <div className="mcp-settings">
                <div className="config-heading">
                  <Mark />
                  <span>Open Artifact</span>
                  <span className="mono">MCP server</span>
                </div>
                <dl>
                  <div>
                    <dt>Server URL</dt>
                    <dd>
                      {install === "railway"
                        ? "https://your-server.up.railway.app/mcp"
                        : "http://localhost:3000/mcp"}
                    </dd>
                  </div>
                </dl>
                <div className="config-footer">
                  <span className="mono">Streamable HTTP</span>
                  <Link href="/docs/connect/">
                    Client setup
                    <Arrow diagonal />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>
        <section
          className="why-section section-pad"
          aria-labelledby="why-title"
        >
          <div>
            <span className="section-index mono">About the project</span>
            <h2 id="why-title">Why I’m making this</h2>
          </div>
          <div className="maker-note">
            <p>
              I like artifacts in Claude Code because I can work with what the
              AI made and show it to someone else.
            </p>
            <p>
              I’m building Open Artifact so I can do the same with other models
              and clients, and host the apps myself.
            </p>
          </div>
          <figure className="maker-signature">
            <a
              href="https://github.com/dusanstanojeviccs"
              aria-label="Dusan on GitHub"
            >
              <img
                src="/dusan.jpg"
                alt="Dusan"
                width="88"
                height="88"
                loading="lazy"
                decoding="async"
              />
            </a>
            <figcaption>— Dusan</figcaption>
          </figure>
        </section>
      </main>
      <footer className="site-footer">
        <div className="footer-top">
          <Link href="/" aria-label="Open Artifact home">
            <Brand />
          </Link>
          <nav aria-label="Footer navigation">
            <Link href="/docs/">Docs</Link>
            <Link href="/docs/issues/">Help</Link>
            <Link href="/docs/contributing/">Contributing</Link>
            <a href={REPO}>GitHub</a>
            <a href={`${REPO}/blob/main/LICENSE`}>MIT license</a>
          </nav>
        </div>
        <div className="footer-bottom mono">
          <span>Open-source artifact server</span>
          <span>openartifact.sh</span>
          <a href="#main">Back to top ↑</a>
        </div>
      </footer>
    </div>
  );
}
