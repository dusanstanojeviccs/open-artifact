// Run only in the deployment job; credentials stay in GitHub's secret environment.
const account = process.env.CLOUDFLARE_ACCOUNT_ID;
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!account || !token)
  throw Error(
    "Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in GitHub Actions secrets.",
  );
const base = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/pages/projects`;
const headers = {
  Authorization: `Bearer ${token}`,
  "Content-Type": "application/json",
};
const project = process.env.PAGES_PROJECT || "open-artifact-website";
const found = await fetch(`${base}/${project}`, { headers });
if (found.ok) console.log("Cloudflare Pages project is ready.");
else if (found.status === 404) {
  const created = await fetch(base, {
    method: "POST",
    headers,
    body: JSON.stringify({ name: project, production_branch: "main" }),
  });
  if (!created.ok)
    throw Error(
      `Cloudflare project creation failed (HTTP ${created.status}); check Pages Edit permissions.`,
    );
  console.log("Created the Cloudflare Pages project.");
} else
  throw Error(
    `Cloudflare project lookup failed (HTTP ${found.status}); check the account and Pages Edit permissions.`,
  );
