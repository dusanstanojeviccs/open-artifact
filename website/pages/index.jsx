import Head from "next/head";
import Link from "next/link";
import { useState } from "react";
import Brand, { GithubIcon } from "../components/Brand";
import ArtifactGallery from "../components/ArtifactGallery";
import ClientLogos from "../components/ClientLogos";
import HarnessLogos from "../components/HarnessLogos";
import { REPO } from "../lib/site";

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
        <section
          className="why-section section-pad"
          id="why"
          aria-labelledby="why-title"
        >
          <h2 id="why-title">
            Why am I making <br />
            this?
          </h2>
          <div className="maker-note">
            <p>
              I like artifacts in Claude Code because I can work with what the
              AI made and show it to someone else.
            </p>
            <p>
              When I hit my Claude usage limit, I switched to ChatGPT. Without
              artifacts, the experience felt so much worse. I missed being able
              to open what I’d just made, try it out, and send someone a link.
            </p>
            <p>
              I’m building Open Artifact so I can do the same with other models
              and clients, and host the apps myself.
            </p>
            <p className="maker-signature">— Dusan</p>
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
