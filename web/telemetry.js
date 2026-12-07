import { init, setRoute } from "@tracewayapp/frontend";

const config = document.currentScript?.dataset;
// Fragments are never visible to the server. Skip credential-bearing landing URLs before init.
if (config?.token && !location.hash && !location.search) {
  init({
    token: config.token,
    baseUrl: config.url,
    version: config.version,
    serviceName: "open-artifact-web",
    sessionRecording: false,
    captureLogs: false,
    captureUserActions: false,
    captureNavigation: false,
    captureResourceTiming: false,
  });
  setRoute(location.pathname.startsWith("/a/") ? "/a/:id" : location.pathname);
}
