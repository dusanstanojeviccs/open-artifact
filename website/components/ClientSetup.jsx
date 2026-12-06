import ToolPicker from "./ToolPicker";
import CopyCode from "./CopyCode";
import {
  clientSetup,
  skillCommand,
  SKILL_DIRECTORIES,
} from "../lib/clients.mjs";

export function ClientInstructions({
  client,
  origin,
  onClientChange,
  compact = false,
}) {
  const setup = clientSetup(client, origin);
  const skill = skillCommand(client);
  return (
    <div className="client-setup">
      {!compact && skill && client !== "cursor" && (
        <p className="client-context">{setup.note}</p>
      )}
      <CopyCode
        instruction={!skill || client === "cursor" ? setup.note : undefined}
        code={setup.code}
        label={setup.label}
        copyLabel={`Copy ${setup.label}`}
        toolbarControl={onClientChange && <ToolPicker value={client} onChange={onClientChange} />}
      >
        {skill && (
          <details key={client} className="client-skill">
            <summary>
              Add the building skill <span aria-hidden="true">+</span>
            </summary>
            <div className="client-skill-body">
              <p>
                Optional: your AI can already read the guide with the MCP tool
                <code> get_building_skill</code>. To also make it a local skill,
                run this in your project folder. It downloads the guide and both
                reference files into <code>{SKILL_DIRECTORIES[client]}</code>.
              </p>
              <p>
                Start a new chat after installing. Ask your AI to use the{" "}
                <code>build-artifact</code> skill.
              </p>
              <CopyCode code={skill} label={`${setup.label} skill`} />
            </div>
          </details>
        )}
      </CopyCode>
    </div>
  );
}

export default function ClientSetup({ origin, client, onClientChange }) {
  return (
    <ClientInstructions
      client={client}
      origin={origin}
      onClientChange={onClientChange}
      compact
    />
  );
}
