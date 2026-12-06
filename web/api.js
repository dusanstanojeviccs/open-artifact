export async function api(path, body, method, headers) {
  const res = await fetch(path, {
    method: method || (body ? "POST" : "GET"),
    headers: body
      ? { ...headers, "Content-Type": "application/json" }
      : headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) {
    const e = new Error(data.error || `Request failed (${res.status})`);
    e.status = res.status;
    e.diagnostics = data.diagnostics;
    throw e;
  }
  return data;
}
export const tool = (name, args) => api(`/api/tools/${name}`, args);
