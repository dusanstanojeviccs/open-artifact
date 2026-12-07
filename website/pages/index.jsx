import Head from "next/head";
import Link from "next/link";
import { useState } from "react";
import Brand, { GithubIcon } from "../components/Brand";
import ArtifactGallery from "../components/ArtifactGallery";
import ClientLogos from "../components/ClientLogos";
import CopyCode from "../components/CopyCode";
import ClientSetup from "../components/ClientSetup";
import HarnessLogos from "../components/HarnessLogos";
import {
  DOCKER_COMMAND,
  INSTALL_COMMAND,
  POWERSHELL_COMMAND,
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
  const [client, setClient] = useState("codex");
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
            <Link href="/showcase/">Showcase</Link>
            <Link href="/docs/">Documentation</Link>
            <a className="github-link" href={REPO}>
              <GithubIcon />
              GitHub
              <Arrow diagonal />
            </a>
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
        <HarnessLogos />
        <div className="setup-section" id="start">
          <div className="setup-row section-pad">
            <div className="setup-copy">
              <span className="step-index mono">Step 1</span>
              <h3>Host the server</h3>
              <p>
                {install === "docker" ? (
                  <>
                    Choose a username and a password of at least 6 characters,
                    then run this command. Open{" "}
                    <a href="http://localhost:3000">localhost:3000</a> to sign
                    in.
                  </>
                ) : install === "local" ? (
                  <>
                    Use Bash on Linux or macOS, or Git Bash or PowerShell on Windows x64.
                    Choose your admin login when prompted. It starts the server in the background. Open{" "}
                    <a href="http://localhost:3000">localhost:3000</a> to sign
                    in.
                  </>
                ) : (
                  <>
                    Choose your username and password in the commands below.
                    They create a Railway project with storage and deploy the
                    server. Open the Railway address to sign in.
                  </>
                )}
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
                    local: INSTALL_COMMAND,
                    railway: RAILWAY_COMMAND,
                  }[install]
                }
                label={
                  {
                    docker: "Docker",
                    local: "Local",
                    railway: "Railway",
                  }[install]
                }
                tabs={[
                  { id: "docker", label: "Docker" },
                  { id: "local", label: "Local" },
                  { id: "railway", label: "Railway" },
                ]}
                activeTab={install}
                onTabChange={setInstall}
              >
                {install === "local" && (
                  <details className="client-skill">
                    <summary>Using PowerShell?</summary>
                    <div className="client-skill-body">
                      <CopyCode code={POWERSHELL_COMMAND} label="PowerShell" />
                    </div>
                  </details>
                )}
              </CopyCode>
            </div>
          </div>
          <div className="setup-row connection-row section-pad" id="connect">
            <div className="setup-copy">
              <span className="step-index mono">Step 2</span>
              <h3>Connect an AI client</h3>
              <p>
                Add the MCP URL to your AI client. Choose a web app or coding
                tool below, then sign in and approve access. Web apps need a
                publicly reachable HTTPS server.
              </p>
              {install === "railway" && (
                <p>
                  Replace <code>your-server.up.railway.app</code> with the
                  domain Railway gave you.
                </p>
              )}
              <Link className="text-link" href="/docs/connect/">
                Connection guide
                <Arrow diagonal />
              </Link>
            </div>
            <div className="connect-detail">
              <ClientSetup
                client={client}
                onClientChange={setClient}
                origin={
                  install === "railway"
                    ? "https://your-server.up.railway.app"
                    : "http://localhost:3000"
                }
              />
            </div>
          </div>
        </div>
        <section className="open-source section-pad" id="open-source" aria-labelledby="open-source-title">
          <h2 id="open-source-title">Open source</h2>
          <div className="maker-note">
            <p>
              Everyone should have access to coding tools and a say
              in how they work. Open Artifact fights vendor lock-in by keeping
              your apps and their data on your own server. You can switch AI
              tools and keep using what you’ve built.
            </p>
            <p>
              Open Artifact is free forever. The MIT license lets anyone fork
              the project, change it, and share their own version.
            </p>
            <a className="text-link" href={`${REPO}/blob/main/LICENSE`}>Read the MIT license <Arrow diagonal /></a>
          </div>
        </section>
        <section
          className="why-section section-pad"
          id="why"
          aria-labelledby="why-title"
        >
          <h2 id="why-title">Note from the Author</h2>
          <div className="maker-note">
            <p>
              I really missed artifacts after switching to ChatGPT and open-weight
              models. Without artifacts, the experience felt so much worse.
            </p>
            <p>
              I’m building Open Artifact so I can do the same with other models
              and clients, and host the apps myself.
            </p>
            <p className="maker-signature">-Dusan</p>
          </div>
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
