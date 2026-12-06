import { useState } from "react";
export default function CopyCode({
  code,
  label = "Terminal",
  tabs,
  activeTab,
  onTabChange,
}) {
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
        {tabs ? (
          <div
            className="install-tabs"
            role="tablist"
            aria-label="Installation method"
          >
            {tabs.map((tab, index) => (
              <button
                key={tab.id}
                role="tab"
                id={`install-tab-${tab.id}`}
                aria-selected={activeTab === tab.id}
                aria-controls="install-panel"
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
                    .getElementById(`install-tab-${tabs[next].id}`)
                    .focus();
                }}
              >
                {tab.label}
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
        )}
        <button
          onClick={copy}
          aria-label={`Copy ${label.toLowerCase()} command`}
        >
          Copy <span aria-hidden="true">⧉</span>
        </button>
      </div>
      <pre
        tabIndex={0}
        role={tabs ? "tabpanel" : undefined}
        id={tabs ? "install-panel" : undefined}
        aria-labelledby={tabs ? `install-tab-${activeTab}` : undefined}
      >
        <code>{code}</code>
      </pre>
      <span className="copy-status" role="status">
        {message}
      </span>
    </div>
  );
}
