// Availability-only pilot. No task commands, work metadata, credentials or timer state.
const EXTENSION_ID = "akeehdafgfimmgabjdbeelcecibbhaeh";
const CLOCKBOOK_ORIGIN = "https://clockbook.up.railway.app";
const PORT_NAME = "clockbook-karbon-availability-v1";
const NONCE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isChallenge(message) {
  return message !== null && typeof message === "object" &&
    Object.keys(message).sort().join(",") === "nonce,protocol,type" &&
    message.type === "availability-challenge" && message.protocol === 1 &&
    typeof message.nonce === "string" && NONCE.test(message.nonce);
}

export function createKarbonPilotBridge({ locallyReady, checkServer }) {
  let port = null, disposed = false, busy = false, lastCheck = -Infinity;
  function connectIfNeeded() {
    if (disposed || port || window.top !== window || location.origin !== CLOCKBOOK_ORIGIN ||
        location.pathname !== "/" || location.search || location.hash ||
        typeof globalThis.chrome?.runtime?.connect !== "function") return;
    // Only establish a bridge in a live authenticated, lease-owning application.
    if (!locallyReady()) return;
    try {
      const connection = chrome.runtime.connect(EXTENSION_ID, { name: PORT_NAME });
      port = connection;
      connection.onDisconnect.addListener(() => {
        // Chrome may disconnect when the extension is removed or its worker stops.
        void chrome.runtime.lastError;
        if (port === connection) port = null;
      });
      connection.onMessage.addListener(async message => {
        if (disposed || port !== connection || !isChallenge(message)) return;
        const reply = available => {
          if (disposed || port !== connection) return;
          try { connection.postMessage({ type: "availability-response", protocol: 1, nonce: message.nonce, available: available === true }); } catch (_) {}
        };
        // Do not turn repeated messages into a new polling/monitoring mechanism.
        if (busy || performance.now() - lastCheck < 3000) { reply(false); return; }
        busy = true; lastCheck = performance.now();
        try {
          if (!locallyReady()) { reply(false); return; }
          const result = await checkServer();
          reply(result?.protocol === 1 && result.available === true && locallyReady());
        } catch (_) { reply(false); }
        finally { busy = false; }
      });
    } catch (_) { port = null; }
  }
  function dispose() {
    disposed = true;
    const connection = port;
    port = null;
    try { connection?.disconnect(); } catch (_) {}
  }
  return { connectIfNeeded, dispose };
}
