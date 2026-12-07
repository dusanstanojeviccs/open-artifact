import TabSelector from "./TabSelector";
import { useState, useEffect } from "react";
export default function CopyCode({
  code,
  label = "Terminal",
  tabs,
  activeTab,
  onTabChange,
  tabGroup = "install",
  tabsLabel = "Installation method",
  copyLabel,
  toolbarControl,
  instruction,
  children,
}) {
  const [message, setMessage] = useState("");
  useEffect(() => setMessage(""), [code]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setMessage("Copied to clipboard.");
    } catch {
      setMessage("Select the command below to copy it manually.");
    }
  }
  return (
    <div className={`code-card${tabs ? " code-card-tabs" : ""}`}>
      <div className="code-toolbar">
        {toolbarControl || (tabs ? (
          <TabSelector
            tabs={tabs}
            activeTab={activeTab}
            tabGroup={tabGroup}
            tabsLabel={tabsLabel}
            onTabChange={(id) => {
              onTabChange(id);
              setMessage("");
            }}
          />
        ) : (
          <span>
            <span className="terminal-sign" aria-hidden="true">
              &gt;_
            </span>
            {label}
          </span>
        ))}
        <button
          onClick={copy}
          aria-label={copyLabel || `Copy ${label.toLowerCase()} command`}
          title={message || undefined}
        >
          {message === "Copied to clipboard."
            ? "Copied"
            : message
              ? "Select code"
              : "Copy"}{" "}
          <span aria-hidden="true">
            {message === "Copied to clipboard." ? "✓" : "⧉"}
          </span>
        </button>
      </div>
      <div
        role={tabs ? "tabpanel" : undefined}
        id={tabs ? `${tabGroup}-panel` : undefined}
        aria-labelledby={tabs ? `${tabGroup}-tab-${activeTab}` : undefined}
      >
        {instruction && <p className="terminal-instruction">{instruction}</p>}
        <pre tabIndex={0}>
          <code>{code}</code>
        </pre>
        {children}
      </div>
      <span className="copy-status" role="status">
        {message}
      </span>
    </div>
  );
}
