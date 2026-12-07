import * as Select from "@radix-ui/react-select";
import { useTheme } from "next-themes";
import { useMounted } from "nextra/hooks";
import { CheckIcon, MoonIcon, SunIcon } from "nextra/icons";

function MonitorIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
      <rect x="3" y="4" width="18" height="13" rx="2" />
      <path d="M12 17v4m-4 0h8" />
    </svg>
  );
}

const themes = [
  { value: "light", label: "Light", Icon: SunIcon },
  { value: "dark", label: "Dark", Icon: MoonIcon },
  { value: "system", label: "System", Icon: MonitorIcon },
];

export default function DocsThemePicker({ lite = false }) {
  const { theme, setTheme } = useTheme();
  const mounted = useMounted();
  const selected = (mounted && themes.find(({ value }) => value === theme)) || themes[0];
  return (
    <Select.Root value={selected.value} onValueChange={setTheme}>
      <Select.Trigger className="docs-theme-trigger" data-lite={lite} aria-label={`Change theme: ${selected.label}`} title="Change theme">
        <span className="docs-theme-icon" aria-hidden="true"><selected.Icon /></span>
        <span className="docs-theme-label">{selected.label}</span>
        <Select.Icon className="docs-theme-chevron">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="m4 6 4 4 4-4" />
          </svg>
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content className="docs-theme-menu" position="popper" side="top" align="start" sideOffset={6} collisionPadding={8}>
          <Select.Viewport>
            {themes.map(({ value, label, Icon }) => (
              <Select.Item className="docs-theme-option" key={value} value={value}>
                <span className="docs-theme-icon" aria-hidden="true"><Icon /></span>
                <Select.ItemText>{label}</Select.ItemText>
                <Select.ItemIndicator className="docs-theme-check"><CheckIcon /></Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
