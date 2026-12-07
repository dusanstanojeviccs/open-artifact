import Link from "next/link";
import Brand from "./Brand";
import { REPO } from "../lib/site";

export default function SiteFooter() {
  return (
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
  );
}
