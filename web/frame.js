// This document is served with CSP sandbox allow-scripts and embedded with the same sandbox.
// It has an opaque origin: it cannot read the host DOM, cookies, or another artifact.
// WebRTC is a separate network capability from fetch/WebSocket. The response CSP
// blocks it; remove constructors too for engines without that newer CSP directive.
for (const name of ['RTCPeerConnection','webkitRTCPeerConnection','mozRTCPeerConnection','RTCIceTransport']) {
  Object.defineProperty(globalThis,name,{value:undefined,writable:false,configurable:false});
}
if (matchMedia('(prefers-color-scheme: dark)').matches) document.documentElement.classList.add('dark');
window.addEventListener('message',function init(event){
  if(event.source!==parent || event.data?.channel!=='artifact-init')return;
  window.removeEventListener('message',init);
  const {snapshot,bundle,css}=event.data;
  window.__artifactInit=snapshot;
  const style=document.createElement('style');style.textContent=css;document.head.append(style);
  const script=document.createElement('script');script.textContent=bundle;document.body.append(script);
});
parent.postMessage({channel:'artifact',method:'ready'},'*');
