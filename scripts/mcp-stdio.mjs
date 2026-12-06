#!/usr/bin/env node
// Dependency-free stdio adapter for clients without remote Streamable HTTP support.
import { createInterface } from "node:readline";
const origin = process.env.ARTIFACT_SERVER_URL?.replace(/\/$/, "");
const token = process.env.ARTIFACT_API_TOKEN;
if (!origin || !token) {
  console.error("Set ARTIFACT_SERVER_URL and ARTIFACT_API_TOKEN");
  process.exit(1);
}
let version = "2025-11-25";
const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of lines) {
  if (!line.trim()) continue;
  let request;
  try {
    request = JSON.parse(line);
    const response = await fetch(`${origin}/mcp`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": version,
      },
      body: line,
      signal: AbortSignal.timeout(60000),
    });
    if (response.status === 202) continue;
    if (!response.ok)
      throw new Error(`Artifact server returned HTTP ${response.status}`);
    const result = await response.json();
    if (request.method === "initialize" && result.result?.protocolVersion)
      version = result.result.protocolVersion;
    process.stdout.write(JSON.stringify(result) + "\n");
  } catch (error) {
    if (request?.id !== undefined)
      process.stdout.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: request.id,
          error: { code: -32603, message: error.message },
        }) + "\n",
      );
    else console.error(error.message);
  }
}
