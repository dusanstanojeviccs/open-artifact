import React, { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function ConnectInstructions() {
  const [endpoint, setEndpoint] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const input = useRef(null);
  useEffect(() => {
    api("/.well-known/oauth-protected-resource/mcp")
      .then(({ resource }) => setEndpoint(resource))
      .catch(() => setError("Could not load this server’s MCP URL. Refresh to try again."));
  }, []);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  async function copyEndpoint() {
    try {
      await navigator.clipboard.writeText(endpoint);
      setError("");
      setCopied(true);
    } catch {
      input.current?.focus();
      input.current?.select();
      setError("Select and copy the URL manually.");
    }
  }
  return (
    <section className="connection-setup" aria-labelledby="connect-client-title">
      <h2 id="connect-client-title">Connect a client</h2>
      <p>In your AI client’s MCP settings, add a remote server using Streamable HTTP and paste the URL below.</p>
      <Label htmlFor="client-endpoint">MCP server URL</Label>
      <div className="endpoint-row">
        <Input id="client-endpoint" ref={input} readOnly value={endpoint} onFocus={(event) => event.target.select()} />
        <Button variant="outline" disabled={!endpoint} onClick={copyEndpoint}>{copied ? "Copied" : "Copy URL"}</Button>
      </div>
      {error && <p role="alert">{error}</p>}
      <p>Choose OAuth if prompted. Sign in to Open Artifact in the browser and approve the connection. Web clients need a publicly reachable HTTPS server.</p>
      <a href="https://openartifact.sh/docs/connect/">Setup instructions by client</a>
    </section>
  );
}

export default function OAuth({ Brand, user }) {
  const complete = location.pathname === "/oauth/complete";
  const connections = location.pathname === "/connections";
  const [details, setDetails] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [params] = useState(() =>
    Object.fromEntries(new URLSearchParams(location.search)),
  );
  useEffect(() => {
    // Remove the short-lived code from browser history after reading it.
    if (complete) history.replaceState(null, "", "/oauth/complete");
    else
      api(
        connections
          ? "/api/oauth/connections"
          : `/api/oauth/authorize${location.search}`,
      )
        .then(setDetails)
        .catch((e) => setError(e.message));
  }, []);
  async function decide(allow) {
    setBusy(true);
    try {
      const result = await api("/api/oauth/authorize", { ...params, allow });
      location.assign(result.redirect_uri);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  return (
    <div className="login-page">
      <header>
        <Brand />
      </header>
      <main className="login oauth-page">
        <div className="eyebrow">Signed in as {user.name}</div>
        {connections ? (
          <>
            <h1>Connected clients</h1>
            <p className="intro">
              Disconnect a client to stop its access to your artifacts.
            </p>
            {details?.length === 0 && <p>No clients connected yet.</p>}
            {details?.map((client) => (
              <div className="oauth-connection" key={client.id}>
                <span>{client.name}</span>
                <Button
                  variant="outline"
                  onClick={async () => {
                    try {
                      await api(
                        `/api/oauth/connections/${client.id}`,
                        undefined,
                        "DELETE",
                      );
                      setDetails(details.filter((c) => c.id !== client.id));
                    } catch (e) {
                      setError(e.message);
                    }
                  }}
                >
                  Disconnect
                </Button>
              </div>
            ))}
            <ConnectInstructions />
            <a href="/">Back to artifacts</a>
          </>
        ) : complete ? (
          <>
            <h1>
              {params.code ? "Finish connecting" : "Connection cancelled"}
            </h1>
            {params.code && (
              <>
                <p className="intro">
                  Copy this one-time code and paste it into the terminal that
                  opened this page. It expires in five minutes.
                </p>
                <Label htmlFor="connection-code">Connection code</Label>
                <Input
                  id="connection-code"
                  readOnly
                  value={params.code}
                  onFocus={(e) => e.target.select()}
                />
                <Button
                  className="primary"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(params.code);
                      setCopied(true);
                    } catch {
                      setError("Select and copy the code above.");
                    }
                  }}
                >
                  {copied ? "Copied" : "Copy code"}
                </Button>
              </>
            )}
          </>
        ) : (
          <>
            <h1>Connect your AI</h1>
            {details && (
              <>
                <p className="intro">
                  <strong>{details.client_name}</strong> wants to connect to
                  Open Artifact.
                </p>
                <p>
                  It will be able to read, create, update and share all your
                  artifacts, including their saved data.
                </p>
                <p className="fine">
                  Only continue if you started this connection. The client
                  supplied this name.
                </p>
                <div className="oauth-destination">
                  <span>Return to</span>
                  <code>{details.redirect_uri}</code>
                </div>
                <div className="oauth-actions">
                  <Button
                    className="primary"
                    disabled={busy}
                    onClick={() => decide(true)}
                  >
                    Connect
                  </Button>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => decide(false)}
                  >
                    Cancel
                  </Button>
                </div>
                <p className="fine">
                  You can disconnect it later from{" "}
                  <a href="/connections">Connected clients</a>.
                </p>
              </>
            )}
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </main>
    </div>
  );
}
