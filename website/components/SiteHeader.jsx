import Link from "next/link";
import { useState } from "react";
import Brand, { GithubIcon } from "./Brand";
import Arrow from "./Arrow";
import { REPO } from "../lib/site";

export default function SiteHeader() {
  const [menu, setMenu] = useState(false);
  return (
    <>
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
            <Link href="/features/" onClick={() => setMenu(false)}>
              Features
            </Link>
            <Link href="/showcase/" onClick={() => setMenu(false)}>Showcase</Link>
            <Link href="/docs/">Documentation</Link>
            <a className="github-link" href={REPO}>
              <GithubIcon />
              GitHub
              <Arrow diagonal />
            </a>
          </nav>
        </div>
      </header>
    </>
  );
}
