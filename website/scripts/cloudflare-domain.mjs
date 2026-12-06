// Attach the project's domain without changing unrelated DNS records.
const account = process.env.CLOUDFLARE_ACCOUNT_ID;
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!account || !token)
  throw Error("Cloudflare deployment credentials are missing.");
const domain = "openartifact.sh";
const project = "open-artifact-website";
const base = "https://api.cloudflare.com/client/v4";
const headers = {
  Authorization: `Bearer ${token}`,
  "Content-Type": "application/json",
};
async function request(path, method = "GET", body) {
  const response = await fetch(base + path, {
    method,
    headers,
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const data = await response.json();
  if (!response.ok || !data.success)
    throw Error(
      `Cloudflare ${method} ${path.split("?")[0]} failed (HTTP ${response.status}, codes ${(data.errors || []).map((e) => e.code).join(", ")}). Check Pages Edit, Zone Read and DNS Edit permissions.`,
    );
  return data.result;
}
const zones = await request(`/zones?name=${domain}`);
const zone = zones.find((z) => z.name === domain);
if (!zone)
  throw Error(
    `The API token cannot see ${domain}. If the zone already exists, grant this token Zone Read and DNS Edit for that zone. Also confirm CLOUDFLARE_ACCOUNT_ID belongs to the account that owns it. The website is available at https://${project}.pages.dev.`,
  );
if (zone.account?.id && zone.account.id !== account)
  throw Error(
    `The token can see ${domain}, but it belongs to a different account than CLOUDFLARE_ACCOUNT_ID. Use the account that owns the zone.`,
  );
console.log(
  `The API token can read the ${domain} zone in the configured account.`,
);
if (zone.status !== "active")
  throw Error(
    `The ${domain} zone is not active. Set its nameservers to: ${(zone.name_servers || []).join(", ")}. The website is available at https://${project}.pages.dev.`,
  );
const path = `/accounts/${encodeURIComponent(account)}/pages/projects/${project}/domains`;
const domains = await request(path);
if (!domains.some((d) => d.name === domain))
  await request(path, "POST", { name: domain });
const records = await request(`/zones/${zone.id}/dns_records?name=${domain}`);
const target = `${project}.pages.dev`;
const conflicting = records.filter(
  (r) =>
    ["CNAME", "A", "AAAA"].includes(r.type) &&
    !(r.type === "CNAME" && r.content === target),
);
if (conflicting.length)
  throw Error(
    `Existing DNS for ${domain} points elsewhere. Review it before pointing the apex to ${target}; unrelated records were kept.`,
  );
if (!records.some((r) => r.type === "CNAME" && r.content === target))
  await request(`/zones/${zone.id}/dns_records`, "POST", {
    type: "CNAME",
    name: domain,
    content: target,
    proxied: true,
    ttl: 1,
  });
console.log(
  `Connected ${domain} to Cloudflare Pages. DNS and certificate activation may take a few minutes.`,
);
