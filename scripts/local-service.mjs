import { mkdir, writeFile, rm, realpath } from "node:fs/promises";
import { join } from "node:path";
import { homedir, userInfo } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
export async function manageService({
  base,
  launcher,
  action = "status",
  platform = process.platform,
  home = homedir(),
  configHome = join(home, ".config"),
  run = runCommand,
}) {
  if (
    !["install", "start", "stop", "restart", "status", "uninstall"].includes(
      action,
    )
  )
    throw Error("service: install, start, stop, restart, status, or uninstall");

  if (platform === "linux") {
    const name = "open-artifact.service",
      dir = join(configHome, "systemd/user"),
      file = join(dir, name);
    const unitQuote = (s) =>
      '"' +
      s
        .replaceAll("\\", "\\\\")
        .replaceAll('"', '\\"')
        .replaceAll("%", "%%")
        .replaceAll("$", "$$") +
      '"';
    if (action === "install") {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await writeFile(
        file,
        `[Unit]\nDescription=Open Artifact\nAfter=network.target\n\n[Service]\nType=simple\nExecStart=${unitQuote(launcher)}\nRestart=always\nRestartSec=5\nUMask=0077\nNoNewPrivileges=true\nPrivateTmp=true\nProtectSystem=full\n\n[Install]\nWantedBy=default.target\n`,
        { mode: 0o600 },
      );
      // Lingering keeps this user service running after logout and starts it at boot.
      if (
        !run("loginctl", ["enable-linger", userInfo().username], {
          optional: true,
        })
      )
        throw Error(
          "Enable lingering for this user before installing the service; your system administrator may need to allow it.",
        );
      run("systemctl", ["--user", "daemon-reload"]);
      run("systemctl", ["--user", "enable", name]);
      run("systemctl", ["--user", "restart", name]);
      run("systemctl", ["--user", "is-active", name]);
      console.log(
        "Background service enabled at boot and restarted. Logs: journalctl --user -u open-artifact",
      );
    } else if (action === "uninstall") {
      run("systemctl", ["--user", "disable", "--now", name]);
      await rm(file, { force: true });
      run("systemctl", ["--user", "daemon-reload"]);
      console.log(
        "Service removed. Your configuration, releases, and artifact data were kept.",
      );
    } else run("systemctl", ["--user", action, name]);
  } else if (platform === "darwin") {
    const label = "sh.openartifact.server",
      domain = `gui/${process.getuid()}`,
      dir = join(home, "Library/LaunchAgents"),
      file = join(dir, `${label}.plist`);
    const xml = (s) =>
      s
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
    if (action === "install") {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await mkdir(join(base, "logs"), { recursive: true, mode: 0o700 });
      await writeFile(
        file,
        `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>Label</key><string>${label}</string><key>ProgramArguments</key><array><string>${xml(launcher)}</string></array><key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>5</integer><key>Umask</key><integer>63</integer><key>StandardOutPath</key><string>${xml(join(base, "logs/server.log"))}</string><key>StandardErrorPath</key><string>${xml(join(base, "logs/server.log"))}</string></dict></plist>`,
        { mode: 0o600 },
      );
      run("launchctl", ["bootout", `${domain}/${label}`], { optional: true });
      run("launchctl", ["enable", `${domain}/${label}`]);
      run("launchctl", ["bootstrap", domain, file]);
      console.log(
        "Background service starts at login and restarts if it stops. Logs are in " +
          join(base, "logs/server.log"),
      );
    } else if (action === "uninstall") {
      run("launchctl", ["bootout", `${domain}/${label}`], { optional: true });
      await rm(file, { force: true });
      console.log("Service removed; artifact data and configuration kept.");
    } else if (action === "status")
      run("launchctl", ["print", `${domain}/${label}`]);
    else if (action === "stop") {
      run("launchctl", ["disable", `${domain}/${label}`]);
      run("launchctl", ["bootout", `${domain}/${label}`], { optional: true });
    } else {
      run("launchctl", ["enable", `${domain}/${label}`]);
      run("launchctl", ["bootstrap", domain, file], { optional: true });
      run("launchctl", ["kickstart", "-k", `${domain}/${label}`]);
    }
  } else
    throw Error("Background services support Linux systemd and macOS launchd");
}
function runCommand(cmd, args, { optional = false } = {}) {
  const r = spawnSync(cmd, args, { stdio: "inherit" });
  if (r.status !== 0 && !optional)
    throw Error(
      `${cmd} failed; background service was not configured successfully`,
    );
  return r.status === 0;
}
// Node resolves import.meta.url through symlinks, but keeps argv[1] as invoked.
// Compare real paths so the installed current/ launcher runs this entrypoint.
const entry = process.argv[1]
  ? await realpath(process.argv[1]).catch(() => null)
  : null;
if (entry === fileURLToPath(import.meta.url)) {
  const [base, _config, launcher, action = "status"] = process.argv.slice(2);
  await manageService({
    base,
    launcher,
    action,
    configHome: process.env.XDG_CONFIG_HOME || undefined,
  });
}
