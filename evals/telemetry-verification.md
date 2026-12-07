# Packaged telemetry verification

On 2026-12-07 at 02:01–02:03 UTC, an amd64 image built from the pending template and live-state changes ran against a fresh local Traceway `devtesting-embedded` database. The test used the seeded React and OpenTelemetry projects and the image's default command with `TRACEWAY_AGENT_ENABLED=true`. No production credentials were used.

| Stimulus | Project and service | Observed in the embedded telemetry database |
| --- | --- | --- |
| Open the library in Chromium and raise a test error | Shoply Storefront, `open-artifact-web` | `exceptions_v2` contained “Open Artifact release verification 20261207” in session `8ff49604-1ef3-40d2-8348-542e11e5dc14`. |
| Sign in and call `list_artifact_templates` through the authenticated tool endpoint | Backend API, `oa-release-backend` | `endpoints_v2` recorded `POST /api/tools/{name}` with trace ID `795698f6d623325ee4956a58bbded913`. The project also received HTTP completion logs and an `open_artifact.tool.calls` metric with value 1 and outcome `ok`. |
| Run the bundled agent with the backend project's ingest token | Backend API, `oa-release-agent` | `metric_points` contained `system.memory.utilization`, `system.disk.io` and `system.network.io` with the agent's service name. |

To repeat, start the Traceway example in a fresh directory, point the Docker image at its browser and OTLP endpoints using the [configuration guide](../website/pages/docs/configuration.mdx), and repeat the three stimuli above. Inspect the receiving projects after at least one metric export interval.
