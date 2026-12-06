export const REPO = "https://github.com/dusanstanojeviccs/open-artifact";
export const INSTALL_COMMAND =
  "curl -fsSL https://install.openartifact.sh/install.sh | bash";
export const WINDOWS_COMMAND =
  '$installer = Join-Path $env:TEMP "open-artifact-install.ps1"\nInvoke-WebRequest https://install.openartifact.sh/install.ps1 -OutFile $installer\npowershell -NoProfile -ExecutionPolicy Bypass -File $installer';
export const LOCAL_COMMAND = `${INSTALL_COMMAND}\n\n# The installer asks for your login and starts the server.\n~/.local/bin/open-artifact service status`;
export const DOCKER_COMMAND = `docker run -d --name open-artifact \\
  -p 127.0.0.1:3000:3000 \\
  -e ARTIFACT_USERNAME=admin \\
  -e ARTIFACT_PASSWORD='choose-a-long-password' \\
  -v open-artifact-data:/data \\
  --restart unless-stopped \\
  dusanstanojeviccs/open-artifact:latest`;
export const RAILWAY_COMMAND = `npm install -g @railway/cli
railway login
git clone https://github.com/dusanstanojeviccs/open-artifact.git
cd open-artifact
railway init --name open-artifact
railway environment production
railway add --service open-artifact \\
  --variables 'ARTIFACT_USERNAME=admin' \\
  --variables 'ARTIFACT_PASSWORD=choose-a-long-password'
railway volume add --mount-path /data
railway domain --port 3000
railway up --detach`;
