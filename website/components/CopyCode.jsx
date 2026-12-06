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
          <div className="install-tabs" role="tablist" aria-label={tabsLabel}>
            {tabs.map((tab, index) => (
              <button
                key={tab.id}
                role="tab"
                aria-label={tab.label}
                title={tab.label}
                id={`${tabGroup}-tab-${tab.id}`}
                aria-selected={activeTab === tab.id}
                aria-controls={`${tabGroup}-panel`}
                tabIndex={activeTab === tab.id ? 0 : -1}
                onClick={() => {
                  onTabChange(tab.id);
                  setMessage("");
                }}
                onKeyDown={(event) => {
                  const next =
                    event.key === "ArrowRight"
                      ? (index + 1) % tabs.length
                      : event.key === "ArrowLeft"
                        ? (index + tabs.length - 1) % tabs.length
                        : event.key === "Home"
                          ? 0
                          : event.key === "End"
                            ? tabs.length - 1
                            : null;
                  if (next === null) return;
                  event.preventDefault();
                  onTabChange(tabs[next].id);
                  setMessage("");
                  document
                    .getElementById(`${tabGroup}-tab-${tabs[next].id}`)
                    .focus();
                }}
              >
                {tab.icon && (
                  <img src={tab.icon} width="16" height="16" alt="" />
                )}
                <span className="code-tab-label">{tab.label}</span>
              </button>
            ))}
          </div>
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
