import Head from "next/head";
import { useState } from "react";
import TabSelector from "../components/TabSelector";
import SiteFooter from "../components/SiteFooter";
import SiteHeader from "../components/SiteHeader";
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
  const [activeId, setActiveId] = useState(examples[0].id);
  const sample = examples.find(({ id }) => id === activeId);
  return (
    <div className="landing template-gallery">
      <Head>
        <title>Showcase — Open Artifact</title>
        <meta
          name="description"
          content="See the prompt and screenshot for each Open Artifact template: document editor, kanban board, todo list and presentation."
        />
        <link rel="canonical" href="https://openartifact.sh/showcase/" />
      </Head>
      <SiteHeader />
      <main id="main" className="page-frame">
        <h1 className="section-pad">Showcase</h1>
        <div className="code-toolbar showcase-toolbar">
          <div className="section-pad">
            <TabSelector
              tabs={examples.map(({ id, category }) => ({ id, label: category }))}
              activeTab={activeId}
              onTabChange={setActiveId}
              tabGroup="showcase"
              tabsLabel="Examples"
            />
          </div>
        </div>
        <section className="section-pad" role="tabpanel" id="showcase-panel" aria-labelledby={`showcase-tab-${activeId}`} tabIndex={0}>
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
      <SiteFooter />
    </div>
  );
}
