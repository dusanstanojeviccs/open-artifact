import Head from "next/head";
import Link from "next/link";
import Brand from "../components/Brand";
export default function NotFound() {
  return (
    <div className="not-found">
      <Head>
        <title>Page not found — Open Artifact</title>
        <meta name="description" content="This Open Artifact page could not be found. Visit the homepage or browse the documentation to find your way." />
        <meta name="robots" content="noindex" />
      </Head>
      <Brand />
      <h1>Page not found.</h1>
      <p>Check the address or head back to the project.</p>
      <Link href="/">Back to Open Artifact</Link>
      <Link href="/docs/">Find something in the docs</Link>
    </div>
  );
}
