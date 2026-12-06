import { useState } from "react";
export default function CopyCode({ code, label = "Terminal" }) {
  const [message, setMessage] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setMessage("Copied to clipboard.");
    } catch {
      setMessage("Select the command below to copy it manually.");
    }
  }
  return (
    <div className="code-card">
      <div className="code-toolbar">
        <span>
          <span className="terminal-sign" aria-hidden="true">
            &gt;_
          </span>
          {label}
        </span>
        <button
          onClick={copy}
          aria-label={`Copy ${label.toLowerCase()} command`}
        >
          Copy <span aria-hidden="true">⧉</span>
        </button>
      </div>
      <pre tabIndex={0}>
        <code>{code}</code>
      </pre>
      <span className="copy-status" role="status">
        {message}
      </span>
    </div>
  );
}
