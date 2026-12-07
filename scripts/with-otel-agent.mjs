// Both children run as the unprivileged application user. Stop and reap the
// sibling on exit so a broken collector cannot masquerade as a healthy pair.
import {spawn} from "node:child_process";
import {hostname} from "node:os";
const endpoint = process.env.TRACEWAY_AGENT_ENDPOINT || process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
if (!endpoint) throw Error("Set TRACEWAY_AGENT_ENDPOINT or OTEL_EXPORTER_OTLP_ENDPOINT when enabling the agent");
const args = ["--config=/etc/open-artifact/agent.yaml"];
if (process.env.TRACEWAY_AGENT_TOKEN) args.push("--config=/etc/open-artifact/agent-auth.yaml");
const agent = spawn("traceway-otel-agent",args,{stdio:"inherit",env:{
  PATH:process.env.PATH, TRACEWAY_ENDPOINT:endpoint,
  TRACEWAY_SERVICE_NAME:process.env.TRACEWAY_AGENT_SERVICE_NAME || hostname(),
  TRACEWAY_TOKEN:process.env.TRACEWAY_AGENT_TOKEN || "",
}});
const app = spawn(process.argv[2],process.argv.slice(3),{stdio:"inherit"});
let stopping=false;
function stop(code){
  if(stopping) return;
  stopping=true;
  process.exitCode=code;
  for(const child of [app,agent]) if(child.exitCode===null && !child.signalCode)child.kill("SIGTERM");
}
for(const [child,isAgent] of [[app,false],[agent,true]]){
  child.once("error",()=>stop(1));
  child.once("exit",(code)=>stop(isAgent ? code || 1 : code ?? 1));
}
process.on("SIGTERM",()=>stop(0));
process.on("SIGINT",()=>stop(0));
