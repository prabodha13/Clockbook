import React, {useEffect, useRef, useState} from "react";
import { Keyboard, X } from "lucide-react";
import {parseQuickSwitchRequest} from "./quickSwitch.js";
import {deviceNonce, pairingSecret, answerDeviceChallenge, readDevice, saveDevice, forgetDevice} from "./quickSwitchDevice.js";

const BRIDGE = "ws://127.0.0.1:47391/quick-switch";
const ORIGIN = "https://clockbook.up.railway.app";
const PAIR_CODE = /^[A-Fa-f0-9]{64}$/;
const ERROR = "ClockBook is not ready. Open ClockBook and resolve any pending checks.";
// Only a reload of the same signed-in tab can use this separate credential.
const RESUME_STORAGE = "clockbook-quick-switch-resume-v2";
function clearResume() { try { sessionStorage.removeItem(RESUME_STORAGE); } catch (_) {} }
function readResume() {
  try {
    const value = JSON.parse(sessionStorage.getItem(RESUME_STORAGE) || "null");
    return value && PAIR_CODE.test(value.key || "") && PAIR_CODE.test(value.binding || "") ? value : null;
  } catch (_) { return null; }
}
function saveResume(binding, key) {
  try { sessionStorage.setItem(RESUME_STORAGE, JSON.stringify({binding,key})); } catch (_) {}
}
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2,"0")).join("");
function newKey() { return hex(crypto.getRandomValues(new Uint8Array(32))); }
async function sessionBinding(scope, token) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([scope,token])))));
}
function isReload() {
  try { return performance.getEntriesByType("navigation")[0]?.type === "reload"; } catch (_) { return false; }
}
export function useQuickSwitch(options) {
  const live = useRef(options);
  live.current = options;
  const socket = useRef(null);
  const operation = useRef(0);
  const retry = useRef(null);
  const pairedVersion = useRef(0);
  const identity = useRef(null);
  const reload = useRef(isReload());
  const offlineReconnect = useRef(false);
  const rememberIntent = useRef(false);
  const [status, setStatus] = useState("Disconnected");
  const [remembered,setRemembered] = useState(false);
  function stopTransport(forget) {
    operation.current++;
    clearTimeout(retry.current);
    retry.current = null;
    const old = socket.current;
    socket.current = null;
    if (forget) {
      clearResume();
      reload.current = false;
      if (old?.readyState === WebSocket.OPEN && pairedVersion.current === 2) {
        try { old.send('{"v":2,"type":"forget"}'); } catch (_) {}
      }
    }
    pairedVersion.current = 0;
    if (old) old.close();
  }
  function disconnect() {
    offlineReconnect.current = false;
    rememberIntent.current = false;
    stopTransport(true);
    setStatus("Disconnected");
  }
  function eligible(scope, token) {
    return !!scope && !!token && live.current.scope === scope && live.current.token === token &&
      live.current.canConnect() && window.top === window && location.origin === ORIGIN;
  }
  function startRemembered(entry, scope, token, op, n=0) {
    if (operation.current !== op || !eligible(scope,token)) return;
    if(entry.expires<=Date.now()) { rememberIntent.current=false; setRemembered(false); setStatus("Remembered device expired. Pair again."); return; }
    // Keep the persistent trust separate from the live connection. Windows
    // startup or a locked companion may take longer than the first few tries.
    rememberIntent.current=true;
    if(n===0) setStatus("Connecting…");
    let client;
    try { client=deviceNonce(); } catch (_) { setStatus("Disconnected"); return; }
    openSocket({v:3,type:"remember",client},null,scope,token,op,()=>{
      if (operation.current!==op || !eligible(scope,token)) return;
      if(n>=4) setStatus("Remembered device. Waiting for Quick Switch…");
      retry.current=setTimeout(()=>{
        retry.current=null;
        startRemembered(entry,scope,token,op,n+1);
      },Math.min(30000,1000*2**Math.min(n,5)));
    },{key:entry.key,scope:live.current.rememberScope});
  }
  async function reconnectRemembered() {
    const {scope,token,rememberScope} = live.current;
    if (!eligible(scope,token) || !rememberScope) return;
    disconnect();
    const op=operation.current;
    setStatus("Connecting…");
    try {
      const entry=await readDevice(rememberScope);
      if (operation.current!==op || !eligible(scope,token)) return;
      setRemembered(!!entry);
      if (entry) startRemembered(entry,scope,token,op);
      else setStatus("Disconnected. Open the companion to pair again.");
    } catch (_) { if(operation.current===op) setStatus("Remembered device unavailable. Pair again."); }
  }
  async function forgetRemembered() {
    const rememberScope=live.current.rememberScope;
    const old=socket.current;
    const notifyingCompanion = old?.readyState===WebSocket.OPEN && pairedVersion.current===3;
    if (notifyingCompanion) {
      try { old.send('{"v":3,"type":"forget-device"}'); } catch (_) {}
    }
    disconnect();
    const op=operation.current;
    try {
      await forgetDevice(rememberScope);
      if(operation.current!==op) return;
      setRemembered(false);
      setStatus(notifyingCompanion ? "Device forgotten. Pair again to reconnect." : "Browser trust removed. To clear the Windows credential too, choose Forget remembered browser in the system tray.");
    } catch (_) {
      if(operation.current===op) setStatus("Could not remove device trust. Use Forget remembered browser in the Windows tray.");
    }
  }
  useEffect(() => {
    // Close the transport on page exit; remembered trust does not keep the
    // connection open. A new verified sign-in is required before reconnecting.
    const hide = () => stopTransport(false);
    const show = event => { if (event.persisted && rememberIntent.current) reconnectRemembered(); else if(event.persisted) disconnect(); };
    const offline = () => {
      // A temporary network loss must not erase the remembered credential.
      stopTransport(true);
      offlineReconnect.current = rememberIntent.current;
      setStatus("Disconnected");
    };
    const online = () => {
      if (!offlineReconnect.current) return;
      offlineReconnect.current = false;
      reconnectRemembered();
    };
    const focus = () => {
      // A suspended Windows companion closes its socket. Retry when the
      // user returns to ClockBook, unless they explicitly disconnected here.
      if (rememberIntent.current && !socket.current && retry.current===null) reconnectRemembered();
    };
    window.addEventListener("focus", focus);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", show);
    const sessionRevoked = event => {
      // Losing web authentication always closes the live transport. The
      // durable companion key is not a login token, and cannot authorize
      // actions until a fresh verified session with the same scope exists.
      // An explicit account/instance security failure still forgets trust.
      if (event.detail?.forgetQuickSwitchDevice === true) {
        void forgetRemembered();
      } else {
        disconnect();
        identity.current = null;
        setRemembered(false);
      }
    };
    window.addEventListener("clockbook-session-revoked", sessionRevoked);
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("focus", focus);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", show);
      window.removeEventListener("clockbook-session-revoked", sessionRevoked);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
      stopTransport(false);
    };
  }, []);
  useEffect(() => {
    const {scope,token} = options;
    if (!token) { disconnect(); identity.current = null; setRemembered(false); return; }
    // During initial loading, wait for the verified user/workspace scope.
    if (!scope || !eligible(scope,token)) {
      if (identity.current) { disconnect(); identity.current = null; setRemembered(false); }
      return;
    }
    if (identity.current) {
      if (identity.current.scope === scope && identity.current.token === token) return;
      disconnect(); setRemembered(false);
    }
    identity.current = {scope,token};
    const saved = reload.current ? readResume() : null;
    reload.current = false;
    const op = ++operation.current;
    // Prefer durable remembered trust over the short-lived reload key.
    // Browser session restoration after reboot can retain an obsolete v2 key.
    if(saved || options.rememberScope) setStatus("Connecting…");
    (async () => {
      let entry=null;
      if(options.rememberScope) {
        try { entry=await readDevice(options.rememberScope); } catch (_) { /* ordinary pairing still works */ }
        if(operation.current!==op || !eligible(scope,token)) return;
        setRemembered(!!entry);
      }
      if(entry) { clearResume(); startRemembered(entry,scope,token,op); return; }
      if(!saved) { clearResume(); setStatus("Disconnected"); return; }
      // Never allow a saved credential to cross a login or workspace change.
      try {
        const binding = await sessionBinding(scope, token);
        if (operation.current !== op || !eligible(scope,token)) return;
        if (binding !== saved.binding) { disconnect(); return; }
        const attempt = n => {
          if (operation.current !== op || !eligible(scope,token)) return;
          let next;
          try { next = newKey(); } catch (_) { disconnect(); return; }
          openSocket({v:2,type:"resume",key:saved.key,next}, binding, scope, token, op, () => {
            if (n < 4) retry.current = setTimeout(() => attempt(n+1), 400 * (n+1));
            else { clearResume(); setStatus("Disconnected. Open the companion to pair again."); }
          });
        };
        attempt(0);
      } catch (_) { if (operation.current === op) disconnect(); }
    })();
  }, [options.scope, options.token, options.rememberScope]);
  async function connect(value, remember=false) {
    const code = value.trim(), {scope,token} = live.current;
    if (!PAIR_CODE.test(code) || !eligible(scope,token)) {
      setStatus("Pairing unavailable. Check the code and ClockBook session."); return;
    }
    disconnect();
    const op = operation.current;
    setStatus("Connecting…");
    if (remember) {
      try {
        if(!live.current.rememberScope) throw new Error();
        const key=await pairingSecret(code), client=deviceNonce();
        if(operation.current!==op || !eligible(scope,token)) return;
        openSocket({v:3,type:"enroll",client},null,scope,token,op,()=>{
          setStatus("Remembered pairing failed. Check the code and install the latest companion, or pair without remembering.");
        },{key,scope:live.current.rememberScope});
      } catch (_) { if(operation.current===op) setStatus("Remembered pairing unavailable. Pair without remembering."); }
      return;
    }
    let binding, next;
    try { binding = await sessionBinding(scope, token); next = newKey(); } catch (_) {}
    if (operation.current !== op || !eligible(scope,token)) return;
    const failure = () => { clearResume(); setStatus("Disconnected. Open the companion to pair again."); };
    const legacy = () => openSocket({v:1,type:"pair",code}, null, scope, token, op, failure);
    if (binding && next) {
      // Older companions reject the v2 handshake without consuming the code.
      // Retry once with the original v1 handshake for a rolling deployment.
      openSocket({v:2,type:"pair",code,next}, binding, scope, token, op, () => {
        retry.current = setTimeout(legacy, 400);
      });
    } else legacy();
  }
  function openSocket(handshake, binding, scope, token, op, failed, deviceAuth=null) {
    if (operation.current !== op || !eligible(scope,token)) return;
    let ws;
    try { ws = new WebSocket(BRIDGE); } catch (_) { failed(); return; }
    socket.current = ws;
    let paired = false, busy = false, snapshot = null, challengeStarted=false, proofSent=false, derived=null;
    let seen = new Set(), epoch = 0, snapshotExpires = 0, lastRefresh = 0;
    const current = () => socket.current === ws && operation.current === op &&
      eligible(scope,token) && ws.readyState === WebSocket.OPEN;
    const ready = () => current() && live.current.ready();
    const send = data => { if (current()) { try {ws.send(JSON.stringify({v: 1, ...data}));} catch (_) {ws.close();} } };
    const deadline = setTimeout(() => { if (!paired && socket.current === ws) ws.close(); }, 12000);
    ws.onopen = () => { if (current()) { try { ws.send(JSON.stringify(handshake)); } catch (_) { ws.close(); } } else ws.close(); };
    ws.onclose = () => {
      clearTimeout(deadline); snapshot = null; seen.clear();
      if (socket.current !== ws || operation.current !== op) return;
      socket.current = null;
      pairedVersion.current = 0;
      if (!paired && eligible(scope,token)) failed();
      else {
        clearResume();
        // Unexpected transport loss (sleep, native restart, update) must not
        // require another pairing or a browser focus event. stopTransport
        // invalidates the operation and cancels this retry on logout, explicit
        // disconnect or scope changes. No timer actions are retried.
        if (paired && handshake.v===3 && rememberIntent.current && eligible(scope,token)) {
          setStatus("Remembered device. Waiting for Quick Switch…");
          retry.current=setTimeout(()=>{
            retry.current=null;
            if (operation.current===op && eligible(scope,token) && rememberIntent.current) reconnectRemembered();
          },1000);
        } else {
          setStatus(handshake.v===3 && paired ? "Device remembered. Reconnect when Quick Switch is running." : "Disconnected. Open the companion to pair again.");
        }
      }
    };
    ws.onerror = () => { if (socket.current === ws) ws.close(); };
    ws.onmessage = async ({data}) => {
      if (!current()) { ws.close(); return; }
      if (!paired) {
        if (handshake.v===3 && !proofSent) {
          if(challengeStarted) { ws.close(); return; }
          challengeStarted=true;
          try {
            const answer=await answerDeviceChallenge(deviceAuth.key,handshake.type,handshake.client,JSON.parse(data));
            if(!current()) return;
            derived=answer.derived;
            proofSent=true;
            ws.send(JSON.stringify({v:3,type:"proof",proof:answer.response}));
          } catch (_) { ws.close(); }
          return;
        }
        if (data !== JSON.stringify({v:handshake.v,type:"paired"})) { ws.close(); return; }
        paired = true;
        pairedVersion.current = handshake.v;
        clearTimeout(deadline);
        clearTimeout(retry.current); retry.current=null;
        if (handshake.v === 2) saveResume(binding,handshake.next);
        if (handshake.v===3 && handshake.type==="enroll") {
          try {
            await saveDevice(deviceAuth.scope,derived);
            if(!current()) return;
            rememberIntent.current=true;
            setRemembered(true);
            // Best effort only; managed browser policy may disallow persistence.
            try { globalThis.navigator?.storage?.persist?.()?.catch(()=>{}); } catch (_) {}
          } catch (_) {
            if(current()) {
              try { ws.send('{"v":3,"type":"forget-device"}'); } catch (_) {}
              disconnect();
              setStatus("Could not save remembered device. Pair without remembering.");
            }
            return;
          }
        }
        if(current()) setStatus("Connected"); return;
      }
      const request = parseQuickSwitchRequest(data);
      if (!request || seen.has(request.id) || seen.size >= 10000) { ws.close(); return; }
      seen.add(request.id);
      if (request.type === "clear") { snapshot = null; epoch++; return; }
      if (busy) { send({type:"error",id:request.id,message:"Another request is in progress."}); return; }
      if (!ready()) {snapshot = null; send({type:"error",id:request.id,message:ERROR}); return;}
      busy = true;
      const requestEpoch = epoch;
      try {
        if (request.type === "read") {
          const refresh = request.refresh || !snapshot || Date.now() - lastRefresh >= 30000;
          const next = await live.current.read(request.query, refresh, ready);
          if (!next || !ready() || epoch !== requestEpoch) throw new Error();
          snapshot = next; snapshotExpires = Date.now() + 12000;
          if (refresh) lastRefresh = Date.now();
          // Segment identifiers are needed only for server-side stale-state checks.
          const display = ({segment, ...row}) => row;
          send({type:"snapshot",id:request.id, running: next.running ? display(next.running) : null, rows: next.rows.map(display), previous: next.previous});
        } else {
          const row = Date.now() < snapshotExpires && [snapshot?.running, ...(snapshot?.rows || [])].find(t => t?.id === request.task);
          const runningId = snapshot?.running?.id || null;
          const runningSegment = snapshot?.running?.segment || null;
          snapshot = null; // every action requires a freshly displayed snapshot
          if (!row || row.blocked) {
            send({type:"error",id:request.id,message:row?.reason || "Refresh the task in Quick Switch."});
            return;
          }
          const ok = await live.current.act(row, runningId, runningSegment, () => ready() && epoch === requestEpoch);
          send(ok ? {type:"success",id:request.id} : {type:"error",id:request.id,message:"Timer update was not confirmed. Refresh and check ClockBook before retrying."});
        }
      } catch (_) { snapshot = null; send({type:"error",id:request.id,message:ERROR}); }
      finally { busy = false; }
    };
  }
  return {status, connect, disconnect, remembered, forgetRemembered, reconnectRemembered};
}
export default function QuickSwitchSetup({connection, openRequest = 0}) {
  const [open,setOpen] = useState(false);
  const [code,setCode] = useState("");
  const [remember,setRemember] = useState(false);
  const [downloading,setDownloading] = useState(false);
  const [downloadError,setDownloadError] = useState("");
  const downloadRequest = useRef(null);
  const lastOpenRequest = useRef(openRequest);
  useEffect(() => {
    if (lastOpenRequest.current !== openRequest) {
      lastOpenRequest.current = openRequest;
      setOpen(true);
    }
  }, [openRequest]);
  const connected = connection.status === "Connected";
  const connecting = connection.status === "Connecting…";
  const waiting = connection.status === "Remembered device. Waiting for Quick Switch…";
  useEffect(() => () => downloadRequest.current?.abort(), []);
  function closeSetup() {
    downloadRequest.current?.abort();
    downloadRequest.current = null;
    setDownloading(false);
    setDownloadError("");
    setOpen(false);
    setCode("");
    setRemember(false);
  }
  async function downloadInstaller() {
    if (downloadRequest.current) return;
    const controller = new AbortController();
    downloadRequest.current = controller;
    setDownloading(true);
    setDownloadError("");
    try {
      const response = await fetch("/api/quick-switch/installer", {
        method:"HEAD",cache:"no-store",signal:controller.signal
      });
      if (controller.signal.aborted) return;
      if (!response.ok) throw new Error();
      // The existing server endpoint selects the approved installer.
      window.location.assign("/api/quick-switch/installer");
    } catch (_) {
      if (!controller.signal.aborted) setDownloadError("Windows installer currently unavailable. Please try again or contact your ClockBook administrator.");
    } finally {
      if (downloadRequest.current === controller) {
        downloadRequest.current = null;
        setDownloading(false);
      }
    }
  }
  return <>
    <button className="cb-btn cb-btn-sm" data-tour="quick-switch" onClick={()=>setOpen(true)} title="Set up the Windows Quick Switch companion"><Keyboard size={14}/>Quick Switch</button>
    {open && <div className="cb-overlay" role="presentation" onClick={closeSetup}>
      <section className="cb-modal" style={{maxWidth:440}} role="dialog" aria-modal="true" aria-label="Quick Switch setup" onClick={e=>e.stopPropagation()}>
        <div className="cb-modal-head"><div className="cb-modal-title">ClockBook Quick Switch</div><button className="cb-btn cb-btn-sm" onClick={closeSetup} aria-label="Close"><X size={16}/></button></div>
        <div style={{padding:20,display:"grid",gap:12}}>
          <div className="cb-hint">Start, pause or switch your timer from Windows. Keep this ClockBook tab open and signed in.</div>
          {!connected && <>
            <button type="button" className="cb-btn cb-btn-primary" style={{minHeight:40}}
              disabled={downloading} aria-busy={downloading} onClick={downloadInstaller}>Download for Windows</button>
            {downloadError && <div className="cb-hint" role="status" style={{margin:0}}>{downloadError}</div>}
          </>}
          <div><strong>Connection:</strong> {connection.status}</div>
          {connection.remembered && <div className="cb-hint" style={{margin:0}}>This device is remembered for 90 days from pairing. Signing out or closing the browser disconnects Quick Switch without forgetting the device. Sign in to the same account and workspace to reconnect.</div>}
          {connected && !connection.remembered && <div className="cb-hint" style={{margin:0}}>Connected for this browser session only. To keep the pairing for 90 days, disconnect and pair again with “Remember this device for 90 days” selected.</div>}
          {waiting && <div className="cb-hint" style={{margin:0}}>Open ClockBook Quick Switch from the Windows Start menu if it has not started automatically. If remembered trust is still valid, it will reconnect automatically.</div>}
          {!connected && !connecting && <>
          <div className="cb-hint">In the Windows system tray, open ClockBook Quick Switch and choose Pair browser. Paste the one-time code below. Allow local network access if your browser asks.</div>
          <label htmlFor="cb-quick-switch-pair">One-time pairing code</label>
          <input id="cb-quick-switch-pair" className="cb-input" type="password" autoComplete="off" spellCheck={false} maxLength={64} value={code} onChange={e=>setCode(e.target.value)} />
          <label style={{display:"flex",alignItems:"flex-start",gap:8,fontSize:13}}>
            <input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)} style={{marginTop:3}}/>
            <span>Remember this device for 90 days <span className="cb-hint" style={{display:"block",marginTop:3}}>Only on your own trusted Windows device. Reconnects after signing in to the same ClockBook account.</span></span>
          </label>
          <button className="cb-btn cb-btn-primary" disabled={!PAIR_CODE.test(code.trim())} onClick={()=>{connection.connect(code,remember);setCode("");setRemember(false);}}>Connect companion</button>
          {connection.remembered && <button className="cb-btn" onClick={connection.reconnectRemembered}>Reconnect remembered device</button>}
          </>}
          {(connected || connecting || waiting) && <button className="cb-btn" onClick={()=>connection.disconnect()}>{connecting || waiting ? "Cancel connection" : "Disconnect"}</button>}
          {connection.remembered && !connecting && <button className="cb-btn" onClick={connection.forgetRemembered}>Forget this device</button>}
          <div className="cb-hint">Close setup before using Quick Switch. Default shortcut: Ctrl + Alt + Space. Change it in the companion's tray menu.</div>
        </div>
      </section>
    </div>}
  </>;
}
