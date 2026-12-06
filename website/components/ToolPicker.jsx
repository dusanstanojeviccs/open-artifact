import * as Select from "@radix-ui/react-select";
import { CLIENTS } from "../lib/clients.mjs";

export default function ToolPicker({ value, onChange }) {
  const selected = CLIENTS.find((tool) => tool.id === value);
  return (
    <Select.Root value={value} onValueChange={onChange}>
      <Select.Trigger className="tool-trigger" aria-label={`Coding tool: ${selected.label}`}>
        <img src={selected.icon} alt="" width="20" height="20" />
        <Select.Value>{selected.label}</Select.Value>
        <Select.Icon asChild>
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
            <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content className="tool-menu" position="popper" align="start" sideOffset={5} collisionPadding={12}>
          <Select.Viewport>
            {CLIENTS.map(({ id, label, icon }) => (
              <Select.Item key={id} value={id} className="tool-option">
                <img src={icon} width="20" height="20" alt="" />
                <Select.ItemText>{label}</Select.ItemText>
                <Select.ItemIndicator className="tool-check">
                  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                    <path d="m3 8 3 3 7-7" fill="none" stroke="currentColor" strokeWidth="1.6" />
                  </svg>
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
