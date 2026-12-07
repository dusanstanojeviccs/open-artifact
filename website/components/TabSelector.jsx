export default function TabSelector({
  tabs,
  activeTab,
  onTabChange,
  tabGroup,
  tabsLabel,
}) {
  return (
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
          onClick={() => onTabChange(tab.id)}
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
  );
}
