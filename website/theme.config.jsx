import { useRouter } from "next/router";
import { Pre, Table } from "nextra/components";
import Brand from "./components/Brand";
import DocsSearch from "./components/DocsSearch";
import DocsThemePicker from "./components/DocsThemePicker";
import { REPO } from "./lib/site";
export default {
  logo: <Brand />,
  components: {
    pre: (props) => <Pre {...props} tabIndex={0} />,
    table: (props) => (
      <Table
        {...props}
        tabIndex={0}
        className="nextra-scrollbar nx-mt-6 nx-p-0 first:nx-mt-0"
      />
    ),
  },
  logoLink: "/",
  project: { link: REPO },
  docsRepositoryBase: `${REPO}/tree/main/website`,
  primaryHue: 354,
  primarySaturation: 90,
  nextThemes: { defaultTheme: "light", storageKey: "open-artifact-docs-theme" },
  themeSwitch: { component: DocsThemePicker },
  search: { component: DocsSearch, placeholder: "Search the docs…" },
  sidebar: { defaultMenuCollapseLevel: 1 },
  toc: { title: "On this page", backToTop: false },
  feedback: {
    content: "Issues on GitHub",
    useLink: () => `${REPO}/issues/new/choose`,
  },
  editLink: { text: "Page source on GitHub" },
  gitTimestamp: null,
  footer: {
    text: (
      <span>
        Open Artifact. <a href={`${REPO}/blob/main/LICENSE`}>MIT licensed.</a>
      </span>
    ),
  },
  useNextSeoProps() {
    return { titleTemplate: "%s — Open Artifact" };
  },
  head() {
    const { asPath } = useRouter();
    const path = asPath.split(/[?#]/)[0];
    return (
      <>
        <meta
          name="description"
          content="How to run Open Artifact, connect an AI client, and use apps with saved state and shared access."
        />
        <link
          rel="canonical"
          href={`https://openartifact.sh${path.endsWith("/") ? path : path + "/"}`}
        />
        <meta
          property="og:image"
          content="https://openartifact.sh/social.png"
        />
        <meta property="og:type" content="website" />
        <meta name="twitter:card" content="summary_large_image" />
      </>
    );
  },
};
