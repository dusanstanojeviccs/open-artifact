import Head from "next/head";
import "nextra-theme-docs/style.css";
import "../styles/global.css";
import "../styles/docs.css";
import "../styles/showcase.css";
const cards = {
  "/features": ["share-features.png", "Open Artifact launch board with production cards grouped by stage."],
  "/showcase": ["share-showcase.png", "Open Artifact document template showing a software handbook and its page outline."],
};
const defaultCard = ["social.png", "Open Artifact — Small apps to use and share."];

export default function App({ Component, pageProps, router }) {
  const [file, alt] = cards[router.pathname] ?? defaultCard;
  const image = `https://openartifact.sh/${file}`;
  return (
    <>
      <Head>
        <meta property="og:image" content={image} />
        <meta property="og:image:type" content="image/png" />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta property="og:image:alt" content={alt} />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:image" content={image} />
        <meta name="twitter:image:alt" content={alt} />
      </Head>
      <Component {...pageProps} />
    </>
  );
}
