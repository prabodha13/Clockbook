// Pilot: approved work context and user-requested controls relayed to the existing authenticated application. No credentials or independent timers.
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

const WORK_KEY = /^[A-Za-z0-9_-]{1,128}$/;
function isWorkChallenge(message) {
  return message !== null && typeof message === "object" &&
    Object.keys(message).sort().join(",") === "nonce,protocol,type,workKey" &&
    (message.type === "work-challenge" || message.type === "work-form-challenge") && message.protocol === 1 &&
    typeof message.nonce === "string" && NONCE.test(message.nonce) &&
    typeof message.workKey === "string" && WORK_KEY.test(message.workKey);
}
const CONTROL_ID = /^[A-Za-z0-9_-]{1,128}$/;
const CONTROL_STATUS = new Set(["todo", "paused", "running", "submitted"]);
function validControlRequest(m) {
  if (!m || typeof m !== "object" || m.protocol !== 1 || typeof m.nonce !== "string" || !NONCE.test(m.nonce) || typeof m.workKey !== "string" || !WORK_KEY.test(m.workKey)) return false;
  if (m.type === "work-controls-challenge") return Object.keys(m).sort().join(",") === "mode,nonce,protocol,type,workKey" && ["entry", "refresh"].includes(m.mode);
  if (m.type !== "work-controls-action" || Object.keys(m).sort().join(",") !== "action,expectedStatus,nonce,panelNonce,protocol,taskId,type,workKey" || typeof m.panelNonce !== "string" || !NONCE.test(m.panelNonce)) return false;
  return m.action === "open" ? m.taskId === "" && m.expectedStatus === "" :
    typeof m.taskId === "string" && CONTROL_ID.test(m.taskId) &&
    ((m.action === "start" && m.expectedStatus === "todo") || (m.action === "resume" && m.expectedStatus === "paused") ||
      (m.action === "pause" && m.expectedStatus === "running") || (m.action === "complete" && ["running", "paused"].includes(m.expectedStatus)));
}
function validControlSnapshot(s) {
  return s && typeof s === "object" && Object.keys(s).sort().join(",") === "asOf,tasks,writable" &&
    Number.isSafeInteger(s.asOf) && s.asOf > 0 && typeof s.writable === "boolean" && Array.isArray(s.tasks) && s.tasks.length <= 50 &&
    new Set(s.tasks.map(t => t?.id)).size === s.tasks.length && s.tasks.every(t => t && typeof t === "object" && Object.keys(t).sort().join(",") === "elapsed,id,name,status" && typeof t.id === "string" && CONTROL_ID.test(t.id) && typeof t.name === "string" && t.name.length <= 512 && CONTROL_STATUS.has(t.status) && Number.isSafeInteger(t.elapsed) && t.elapsed >= 0 && t.elapsed <= 315360000);
}
function validMetadata(m) {
  return m && typeof m === "object" && Object.keys(m).sort().join(",") === "client_code,clockbook_client_name,karbon_client_name,match,title" &&
    ["matched", "missing_code", "not_found", "ambiguous", "name_conflict"].includes(m.match) &&
    [m.title, m.karbon_client_name, m.clockbook_client_name].every(x => typeof x === "string" && x.length <= 512) &&
    typeof m.client_code === "string" && m.client_code.length <= 256 && m.title.trim().length > 0;
}
const REASONS = new Set(["work_not_authorised", "karbon_rate_limited", "karbon_lookup_failed", "karbon_invalid_response", "pilot_disabled", "not_authorised", "session_binding", "stale_heartbeat", "session_changed", "local_lease", "monitoring_inactive", "screen_locked", "offline", "local_check_failed", "monitoring_permission", "form_blocked", "control_blocked", "control_expired", "control_changed"]);

// Pilot-only lease check. Never acquire a missing lease or replace another owner.
// Preflight permits an expired own lease only to ask the server for authorisation.
// Renewal is performed only after a positive server response, with a fresh read.
export function checkPilotLocalLease(storage, key, tabId, mode = "strict", now = Date.now()) {
  if (!key || !tabId) return false;
  const lease = JSON.parse(storage.getItem(key) || "null");
  if (lease?.tabId !== tabId || typeof lease.expiresAt !== "number" ||
      !Number.isFinite(lease.expiresAt) || lease.expiresAt <= 0) return false;
  if (lease.expiresAt > now) return true;
  if (mode === "preflight") return true;
  if (mode !== "renew") return false;
  storage.setItem(key, JSON.stringify({ tabId, expiresAt: now + 12000 }));
  const confirmed = JSON.parse(storage.getItem(key) || "null");
  return confirmed?.tabId === tabId && confirmed.expiresAt === now + 12000;
}

export function createKarbonPilotBridge({ localStatus, checkServer, openWorkForm, readControls, runControlAction }) {
  let port = null, disposed = false, busy = false, lastCheck = -Infinity;
  let formNonce = null, returnPending = null, controlSession = null;
  const controlNonces = new Set();
  function clearControls(notify = true) {
    const prior = controlSession;
    controlSession = null;
    if (notify && prior && port && !disposed) try { port.postMessage({ type: "work-controls-update", protocol: 1, panelNonce: prior.nonce, snapshot: null }); } catch (_) {}
  }
  function publishControls() {
    const session = controlSession;
    if (!session || disposed || !port) return;
    if (Date.now() >= session.expires) { clearControls(); return; }
    // Passive updates reuse the application's state, not API calls or lease renewal.
    let snapshot = null;
    try { if (localStatus("strict") === "ready") snapshot = readControls?.(session.metadata, session.workKey, session.context); } catch (_) {}
    try { port.postMessage({ type: "work-controls-update", protocol: 1, panelNonce: session.nonce, snapshot: validControlSnapshot(snapshot) ? snapshot : null }); } catch (_) {}
  }

  let retryTimer = null, retryCount = 0;
  function settleReturn(ok) {
    const request = returnPending;
    if (!request) return;
    returnPending = null;
    clearTimeout(request.timeout);
    if (ok && formNonce === request.nonce) formNonce = null;
    request.resolve(ok === true);
  }
  // Navigation only: the existing authenticated tab is never closed or replaced.
  function returnToKarbon() {
    if (disposed || !port || !formNonce || returnPending) return Promise.resolve(false);
    const connection = port, nonce = formNonce;
    return new Promise(resolve => {
      returnPending = { connection, nonce, resolve, timeout: setTimeout(() => settleReturn(false), 5000) };
      try { connection.postMessage({ type: "work-form-return", protocol: 1, nonce }); }
      catch (_) { settleReturn(false); }
    });
  }
  const retryDelays = [1000, 3000, 10000];
  function cancelRetry() {
    if (retryTimer !== null) clearTimeout(retryTimer);
    retryTimer = null;
  }
  function scheduleRetry() {
    if (disposed || port || retryTimer !== null || retryCount >= retryDelays.length) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      connectIfNeeded();
    }, retryDelays[retryCount++]);
  }
  function connectIfNeeded() {
    if (disposed || port || window.top !== window || location.origin !== CLOCKBOOK_ORIGIN ||
        location.pathname !== "/" || location.search || location.hash ||
        typeof globalThis.chrome?.runtime?.connect !== "function") return;
    // Authenticated application effect owns this diagnostic-only connection.
    // Readiness is still mandatory before any server check or positive response.
    try {
      const connection = chrome.runtime.connect(EXTENSION_ID, { name: PORT_NAME });
      port = connection;
      connection.onDisconnect.addListener(() => {
        // Chrome may disconnect when the extension is removed or its worker stops.
        void chrome.runtime.lastError;
        if (port === connection) {
          if (returnPending?.connection === connection) settleReturn(false);
          clearControls(false);
          controlNonces.clear();
          port = null;
          scheduleRetry();
        }
      });
      connection.onMessage.addListener(async message => {
        if (!disposed && port === connection && returnPending?.connection === connection &&
            message && typeof message === "object" && Object.keys(message).sort().join(",") === "nonce,ok,protocol,type" &&
            message.type === "work-form-return-response" && message.protocol === 1 &&
            message.nonce === returnPending.nonce && typeof message.ok === "boolean") {
          settleReturn(message.ok);
          return;
        }
        if (!disposed && port === connection && validControlRequest(message)) {
          const action = message.type === "work-controls-action";
          const reply = (available, reason, details) => {
            if (disposed || port !== connection) return;
            try { connection.postMessage({ type: "work-controls-response", protocol: 1, nonce: message.nonce, available, reason, ...(available ? { details } : {}) }); } catch (_) {}
          };
          if (busy || (!action && performance.now() - lastCheck < 3000)) { reply(false, "local_cooldown"); return; }
          if (controlNonces.has(message.nonce)) { reply(false, "control_expired"); return; }
          const prior = controlSession;
          if (action && (!prior || prior.nonce !== message.panelNonce || prior.workKey !== message.workKey || prior.expires <= Date.now())) { reply(false, "control_expired"); return; }
          if (action && message.action !== "open" && !prior.context?.mapped_tasks?.some(t => t.id === message.taskId && t.status !== "submitted")) { reply(false, "control_changed"); return; }
          if (controlNonces.size >= 512) { clearControls(); reply(false, "control_expired"); return; }
          controlNonces.add(message.nonce);
          busy = true; if (!action) lastCheck = performance.now();
          const deadline = Date.now() + 17000;
          try {
            const status = localStatus("preflight");
            if (status !== "ready") { reply(false, REASONS.has(status) ? status : "local_check_failed"); return; }
            const result = await checkServer(message.workKey);
            if (disposed || port !== connection) return;
            const approved = result?.protocol === 1 && result.available === true && result.reason === "available" && validMetadata(result.metadata);
            const after = localStatus(approved ? "renew" : "preflight");
            if (after !== "ready") { reply(false, REASONS.has(after) ? after : "local_check_failed"); return; }
            if (!approved) { clearControls(); reply(false, result?.protocol === 1 && REASONS.has(result.reason) ? result.reason : "backend_response"); return; }
            const context = result.task_context;
            const stillCurrent = () => Date.now() < deadline && !disposed && port === connection && (!action || controlSession === prior && prior.expires > Date.now()) && localStatus("strict") === "ready";
            if (!stillCurrent()) { reply(false, "control_expired"); return; }
            if (action) {
              let outcome;
              if (message.action === "open") outcome = openWorkForm?.(result.metadata, message.workKey, context) === true ? "form" : false;
              else if (context?.writable === true && !context.mapping_blocked && context.mapped_tasks?.some(t => t.id === message.taskId && t.status === message.expectedStatus))
                outcome = await runControlAction?.(result.metadata, message.workKey, context, message, stillCurrent);
              if (disposed || port !== connection) return;
              if (outcome === "form") { clearControls(false); formNonce = message.nonce; reply(true, "available", { kind: "form" }); }
              else if (outcome === "requested" && controlSession === prior) { prior.metadata = result.metadata; prior.context = context; reply(true, "available", { kind: "requested" }); }
              else { clearControls(); reply(false, "control_changed"); }
            } else {
              const snapshot = readControls?.(result.metadata, message.workKey, context);
              if (!validControlSnapshot(snapshot)) { reply(false, "control_blocked"); return; }
              if (message.mode === "entry" && (!snapshot.writable || !snapshot.tasks.some(t => t.status !== "submitted"))) {
                if (openWorkForm?.(result.metadata, message.workKey, context) !== true) { reply(false, "form_blocked"); return; }
                clearControls(); formNonce = message.nonce; reply(true, "available", { kind: "form" });
              } else {
                clearControls(false);
                controlSession = { nonce: message.nonce, workKey: message.workKey, metadata: result.metadata, context, expires: Date.now() + 120000 };
                reply(true, "available", { kind: "panel", snapshot });
              }
            }
          } catch (err) { reply(false, err?.status === 401 ? "session_rejected" : err?.status === 429 ? "rate_limited" : "backend_error"); }
          finally { busy = false; }
          return;
        }
        const work = isWorkChallenge(message);
        const form = work && message.type === "work-form-challenge";
        if (disposed || port !== connection || (!isChallenge(message) && !work)) return;
        const reply = (available, reason, metadata) => {
          if (disposed || port !== connection) return;
          try { connection.postMessage({ type: form ? "work-form-response" : work ? "work-response" : "availability-response", protocol: 1, nonce: message.nonce, available: available === true, reason, ...(work && available && validMetadata(metadata) ? { metadata } : {}) }); } catch (_) {}
        };
        // Do not turn repeated messages into a new polling/monitoring mechanism.
        if (busy || performance.now() - lastCheck < 3000) { reply(false, "local_cooldown"); return; }
        retryCount = 0; cancelRetry();
        busy = true; lastCheck = performance.now();
        try {
          const status = localStatus("preflight");
          if (status !== "ready") { reply(false, REASONS.has(status) ? status : "local_check_failed"); return; }
          const result = await checkServer(work ? message.workKey : undefined);
          if (disposed || port !== connection) return;
          const approved = result?.protocol === 1 && result.available === true && result.reason === "available" && (!work || validMetadata(result.metadata));
          const after = localStatus(approved ? "renew" : "preflight");
          if (after !== "ready") { reply(false, REASONS.has(after) ? after : "local_check_failed"); return; }
          if (approved) {
            if (form && (typeof openWorkForm !== "function" || openWorkForm(result.metadata, message.workKey, result.task_context) !== true)) { reply(false, "form_blocked"); return; }
            if (form) { clearControls(); formNonce = message.nonce; }
            reply(true, "available", result.metadata);
          }
          else reply(false, result?.protocol === 1 && REASONS.has(result.reason) ? result.reason : "backend_response");
        } catch (err) { reply(false, err?.status === 401 ? "session_rejected" : err?.status === 429 ? "rate_limited" : "backend_error"); }
        finally { busy = false; }
      });
    } catch (_) { port = null; scheduleRetry(); }
  }
  function dispose() {
    disposed = true;
    cancelRetry();
    settleReturn(false);
    formNonce = null;
    clearControls(false);
    controlNonces.clear();
    const connection = port;
    port = null;
    try { connection?.disconnect(); } catch (_) {}
  }
  // Existing heartbeat and genuine lifecycle events may recover a disconnected port.
  // No keepalive messages or additional server requests are sent.
  function recoverConnection() {
    if (disposed || port) return;
    cancelRetry();
    retryCount = 0;
    connectIfNeeded();
  }
  return { connectIfNeeded: recoverConnection, dispose, returnToKarbon, publishControls };
}
