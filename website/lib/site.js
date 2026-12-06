export const REPO = "https://github.com/dusanstanojeviccs/open-artifact";
export const INSTALL_COMMAND =
  "curl -fsSL https://raw.githubusercontent.com/dusanstanojeviccs/open-artifact/main/scripts/install.sh | bash";
export const DOCKER_COMMAND = `docker run -d --name open-artifact \\
  -p 127.0.0.1:3000:3000 \\
  --env-file .env \\
  -e ALLOW_OUTSIDE_REQUESTS=true \\
  -e HOST=0.0.0.0 -e DATA_DIR=/data \\
  -v open-artifact-data:/data \\
  --restart unless-stopped \\
  dusanstanojeviccs/open-artifact:latest`;
