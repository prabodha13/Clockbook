import React, {useEffect, useRef, useState} from "react";
import { Keyboard, X } from "lucide-react";
import {parseQuickSwitchRequest} from "./quickSwitch.js";

const BRIDGE = "ws://127.0.0.1:47391/quick-switch";
const ORIGIN = "https://clockbook.up.railway.app";
const PAIR_CODE = /^[A-Fa-f0-9]{64}$/;
const ERROR = "ClockBook is not ready. Open ClockBook and resolve any pending checks.";
export function useQuickSwitch(options) {
  const live = useRef(options);
  live.current = options;
  const socket = useRef(null);
  const [status, setStatus] = useState("Disconnected");
  function disconnect() {
    const old = socket.current;
    socket.current = null;
    if (old) old.close();
    setStatus("Disconnected");
  }
  useEffect(() => {
    const close = () => disconnect();
    window.addEventListener("pagehide", close);
    window.addEventListener("clockbook-session-revoked", close);
    window.addEventListener("offline", close);
    return () => {
      window.removeEventListener("pagehide", close);
      window.removeEventListener("clockbook-session-revoked", close);
      window.removeEventListener("offline", close);
      disconnect();
    };
  }, [options.scope, options.token]);
  function connect(value) {
    const code = value.trim();
    if (!PAIR_CODE.test(code) || !live.current.scope || !live.current.canConnect() || window.top !== window ||
        location.origin !== ORIGIN) { setStatus("Pairing unavailable. Check the code and ClockBook session."); return; }
    disconnect();
    const scope = live.current.scope, token = live.current.token;
    let ws;
    try { ws = new WebSocket(BRIDGE); } catch (_) { setStatus("Could not connect to the companion."); return; }
    socket.current = ws;
    setStatus("Connecting…");
    let paired = false, busy = false, snapshot = null;
    let seen = new Set(), epoch = 0, snapshotExpires = 0, lastRefresh = 0;
    const current = () => socket.current === ws && live.current.scope === scope &&
      live.current.token === token && live.current.canConnect() && ws.readyState === WebSocket.OPEN;
    const ready = () => current() && live.current.ready();
    const send = data => { if (current()) { try {ws.send(JSON.stringify({v: 1, ...data}));} catch (_) {ws.close();} } };
    const deadline = setTimeout(() => { if (!paired && socket.current === ws) ws.close(); }, 12000);
    ws.onopen = () => { if (current()) send({type:"pair", code}); else ws.close(); };
    ws.onclose = () => {
      clearTimeout(deadline); snapshot = null; seen.clear();
      if (socket.current === ws) {socket.current = null; setStatus("Disconnected. Open the companion to pair again.");}
    };
    ws.onerror = () => { if (socket.current === ws) ws.close(); };
    ws.onmessage = async ({data}) => {
      if (!current()) { ws.close(); return; }
      if (!paired) {
        if (data !== '{"v":1,"type":"paired"}') { ws.close(); return; }
        paired = true; clearTimeout(deadline); setStatus("Connected"); return;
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
  return {status, connect, disconnect};
}
export default function QuickSwitchSetup({connection}) {
  const [open,setOpen] = useState(false);
  const [code,setCode] = useState("");
  const [downloading,setDownloading] = useState(false);
  const [downloadError,setDownloadError] = useState("");
  const downloadRequest = useRef(null);
  const connected = connection.status === "Connected";
  const connecting = connection.status === "Connecting…";
  useEffect(() => () => downloadRequest.current?.abort(), []);
  function closeSetup() {
    downloadRequest.current?.abort();
    downloadRequest.current = null;
    setDownloading(false);
    setDownloadError("");
    setOpen(false);
    setCode("");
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
    <button className="cb-btn cb-btn-sm" onClick={()=>setOpen(true)} title="Set up the Windows Quick Switch companion"><Keyboard size={14}/>Quick Switch</button>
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
          {!connected && !connecting && <>
          <div className="cb-hint">In the Windows system tray, open ClockBook Quick Switch and choose Pair browser. Paste the one-time code below. Allow local network access if your browser asks.</div>
          <label htmlFor="cb-quick-switch-pair">One-time pairing code</label>
          <input id="cb-quick-switch-pair" className="cb-input" type="password" autoComplete="off" spellCheck={false} maxLength={64} value={code} onChange={e=>setCode(e.target.value)} />
          <button className="cb-btn cb-btn-primary" disabled={!PAIR_CODE.test(code.trim())} onClick={()=>{connection.connect(code);setCode("");}}>Connect companion</button>
          </>}
          {(connected || connecting) && <button className="cb-btn" onClick={()=>connection.disconnect()}>{connecting ? "Cancel connection" : "Disconnect"}</button>}
          <div className="cb-hint">Close setup before using Quick Switch. Default shortcut: Ctrl + Alt + Space. Change it in the companion's tray menu.</div>
        </div>
      </section>
    </div>}
  </>;
}
