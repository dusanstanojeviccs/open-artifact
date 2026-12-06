import { useState } from "react";
import CopyCode from "./CopyCode";
import {
  CLIENTS,
  clientSetup,
  skillCommand,
  SKILL_DIRECTORIES,
} from "../lib/clients.mjs";

export function ClientInstructions({ client, origin, tabs, onTabChange }) {
  const setup = clientSetup(client, origin);
  const skill = skillCommand(client);
  return (
    <div className="client-setup">
      <CopyCode
        code={setup.code}
        label={setup.label}
        copyLabel={`Copy ${setup.label}`}
        tabs={tabs ? CLIENTS : undefined}
        activeTab={client}
        onTabChange={onTabChange}
        tabGroup="connect"
        tabsLabel="AI client"
      >
        <div className="client-instructions">
          <p>{setup.note}</p>
          {skill ? (
            <details key={client} className="client-skill">
              <summary>
                Add the building skill <span aria-hidden="true">+</span>
              </summary>
              <p>
                Optional: your AI can already read the guide with the MCP tool
                <code> get_building_skill</code>. To also make it a local skill,
                run this in your project folder. It downloads the guide and both
                reference files into <code>{SKILL_DIRECTORIES[client]}</code>.
              </p>
              <CopyCode code={skill} label={`${setup.label} skill`} />
              <p>
                Start a new chat after installing. Ask your AI to use the{" "}
                <code>build-artifact</code> skill.
              </p>
            </details>
          ) : (
            <p className="client-guide">
              Ask your AI: “Read <code>get_building_skill</code> from Open
              Artifact, then build my artifact.” No local skill support is
              needed for this.
            </p>
          )}
        </div>
      </CopyCode>
    </div>
  );
}

export default function ClientSetup({ origin }) {
  const [client, setClient] = useState("claude");
  return (
    <ClientInstructions
      client={client}
      origin={origin}
      tabs
      onTabChange={setClient}
    />
  );
}
