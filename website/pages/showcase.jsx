import Head from "next/head";
import Link from "next/link";
import { useState } from "react";
import Brand from "../components/Brand";
import { templateShowcase } from "../examples/template-showcase.mjs";

export function getStaticProps() {
  const examples = templateShowcase.map(
    ({ id, title, category, prompt, alt }) => ({
      id,
      title,
      category,
      prompt,
      alt,
    }),
  );
  return { props: { examples } };
}

export default function Showcase({ examples }) {
  const [sample, choose] = useState(examples[0]);
  return (
    <div className="landing template-gallery">
      <Head>
        <title>Template showcase — Open Artifact</title>
        <meta
          name="description"
          content="See the prompt and screenshot for each Open Artifact template: document editor, kanban board, todo list and presentation."
        />
        <link rel="canonical" href="https://openartifact.sh/showcase/" />
      </Head>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="site-header">
        <div className="nav-wrap">
          <Link href="/" aria-label="Open Artifact home">
            <Brand />
          </Link>
          <Link href="/docs/templates/">Template guide</Link>
        </div>
      </header>
      <main id="main">
        <h1>Template showcase</h1>
        <nav aria-label="Examples">
          {examples.map((s) => (
            <button
              key={s.id}
              aria-pressed={sample.id === s.id}
              onClick={() => choose(s)}
            >
              {s.category}
            </button>
          ))}
        </nav>
        <section aria-labelledby="sample-title">
          <h2 id="sample-title">{sample.title}</h2>
          <h3>Prompt</h3>
          <blockquote>{sample.prompt}</blockquote>
          <picture>
            <source
              media="(max-width: 600px)"
              width="390"
              height="720"
              srcSet={`/screenshots/${sample.id}-mobile.png`}
            />
            <img
              src={`/screenshots/${sample.id}-desktop.png`}
              alt={sample.alt}
              width="1200"
              height="724"
            />
          </picture>
        </section>
      </main>
    </div>
  );
}
