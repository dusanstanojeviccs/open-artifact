$ErrorActionPreference = 'Stop'
$env:OPEN_ARTIFACT_RELEASE_DIR = (Resolve-Path release).Path
$archive = Get-Item release/open-artifact-x86_64-pc-windows-msvc.tar.gz
"$((Get-FileHash $archive).Hash)  $($archive.Name)" | Set-Content release/checksums.txt -Encoding ascii
$env:ARTIFACT_USERNAME = 'windows-eval'
$env:ARTIFACT_PASSWORD = 'abcdef'
& ./scripts/install.ps1
$origin = 'http://127.0.0.1:3000'
$headers = @{Origin='http://localhost:3000'}
Invoke-RestMethod "$origin/api/login" -Method Post -ContentType application/json -Body (@{username=$env:ARTIFACT_USERNAME;password=$env:ARTIFACT_PASSWORD}|ConvertTo-Json) -SessionVariable session
$app = Invoke-RestMethod "$origin/api/tools/create_artifact" -Method Post -ContentType application/json -Body (@{title='Windows install';source='export default function App(){return <h1>Windows</h1>}'}|ConvertTo-Json) -WebSession $session -Headers $headers
if (!$app.artifact_id) { throw 'Artifact creation failed' }
& ./scripts/install.ps1
$result = Invoke-RestMethod "$origin/api/artifacts/$($app.artifact_id)" -WebSession $session
if ($result.spec.title -ne 'Windows install') { throw 'The artifact did not survive upgrade' }
