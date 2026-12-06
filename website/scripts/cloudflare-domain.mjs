// DNS can be configured by the owner; attaching the hostname to Pages is a
// separate, required step. This needs only the existing Pages Edit permission.
const account = process.env.CLOUDFLARE_ACCOUNT_ID;
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!account || !token)
  throw Error("Cloudflare deployment credentials are missing.");
const domain = process.env.PAGES_DOMAIN || "openartifact.sh";
const project = process.env.PAGES_PROJECT || "open-artifact-website";
const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/pages/projects/${project}/domains`;
const headers = {
  Authorization: `Bearer ${token}`,
  "Content-Type": "application/json",
};
async function request(method = "GET", body) {
  const response = await fetch(url, {
    method,
    headers,
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const data = await response.json();
  if (!response.ok || !data.success)
    throw Error(
      `Cloudflare Pages domain ${method} failed (HTTP ${response.status}, codes ${(data.errors || []).map((e) => e.code).join(", ")}). Check Pages Edit permission and the account ID.`,
    );
  return data.result;
}
const domains = await request();
const existing = domains.find((d) => d.name === domain);
const connected = existing || (await request("POST", { name: domain }));
console.log(
  `Pages domain ${domain}: ${connected.status || "pending validation"}.`,
);
if (connected.status !== "active") {
  console.log(
    `DNS must point ${domain} to ${project}.pages.dev. Cloudflare will finish HTTPS validation automatically.`,
  );
  if (domain === "install.openartifact.sh" && project === "open-artifact-install")
    await import("./install-dns.mjs");
}
