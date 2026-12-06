// Create only the requested installer alias. Preserve existing DNS records.
import { resolveCname } from "node:dns/promises";
const name = "install.openartifact.sh",
  target = "open-artifact-install.pages.dev";
const headers = {
  Authorization: "Bearer " + process.env.CLOUDFLARE_API_TOKEN,
  "Content-Type": "application/json",
};
async function api(path, body) {
  const response = await fetch("https://api.cloudflare.com/client/v4/" + path, {
    headers,
    method: body ? "POST" : "GET",
    body: body && JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok || !result.success)
    throw Error(
      "Installer DNS requires Zone Read and DNS Edit for openartifact.sh (HTTP " +
        response.status +
        ").",
    );
  return result.result;
}
if (!(await resolveCname(name).catch(() => [])).includes(target)) {
  const [zone] = await api("zones?name=openartifact.sh");
  if (!zone)
    throw Error("Cannot access the openartifact.sh zone to create " + name);
  const base = "zones/" + zone.id + "/dns_records";
  const records = await api(base + "?name=" + name);
  if (!records.length)
    await api(base, {
      type: "CNAME",
      name,
      content: target,
      ttl: 1,
      proxied: true,
    });
  else if (!records.some((r) => r.type === "CNAME" && r.content === target))
    throw Error("An existing DNS record for " + name + " points elsewhere.");
}
