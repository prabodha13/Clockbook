// Browser-only, per-profile trust. A non-extractable HMAC key never enters
// localStorage, the login session, application logs or the server API.
const DB = "clockbook-quick-switch-device-v3";
const STORE = "trust";
const SLOT = "remembered";
const TTL = 90 * 24 * 60 * 60 * 1000;
const HEX = /^[0-9a-f]{64}$/;
export const deviceHex = bytes => Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
export function deviceNonce() { return deviceHex(crypto.getRandomValues(new Uint8Array(32))); }
function bytes(value) {
  if (typeof value !== "string" || !HEX.test(value.toLowerCase())) throw new Error("Invalid device proof");
  return Uint8Array.from(value.match(/../g), x=>parseInt(x,16));
}
async function importSecret(raw) {
  try { return await crypto.subtle.importKey("raw",raw,{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]); }
  finally { raw.fill(0); }
}
export const pairingSecret = code => importSecret(bytes(code));
export async function deviceIdentity(scope) {
  return deviceHex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(scope))));
}
function material(mode,side,client,server) {
  if (!["enroll","remember"].includes(mode) || !["server","client","key"].includes(side) ||
      !HEX.test(client) || !HEX.test(server)) throw new Error("Invalid challenge");
  return new TextEncoder().encode(`clockbook-device-v3|${mode}|${side}|${client}|${server}`);
}
async function proof(key,mode,side,client,server) {
  return new Uint8Array(await crypto.subtle.sign("HMAC",key,material(mode,side,client,server)));
}
export async function answerDeviceChallenge(key,mode,client,message) {
  if (!message || Object.keys(message).sort().join(",") !== "proof,server,type,v" ||
      message.v !== 3 || message.type !== "challenge" || typeof message.server !== "string" ||
      typeof message.proof !== "string" || !HEX.test(message.server) || !HEX.test(message.proof)) throw new Error("Invalid challenge");
  const server=message.server;
  if (!await crypto.subtle.verify("HMAC",key,bytes(message.proof),material(mode,"server",client,server))) throw new Error("Untrusted companion");
  const response=deviceHex(await proof(key,mode,"client",client,server));
  return {response, derived: mode === "enroll" ? await importSecret(await proof(key,mode,"key",client,server)) : null};
}
function openDb() {
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(DB,1);
    req.onupgradeneeded=()=>{ if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); };
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
    req.onblocked=()=>reject(new Error("Device storage blocked"));
  });
}
async function transaction(mode, work) {
  const db=await openDb();
  try {
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction(STORE,mode);
      let result;
      tx.oncomplete=()=>resolve(result);
      tx.onabort=()=>reject(tx.error || new Error("Device storage unavailable"));
      tx.onerror=()=>reject(tx.error || new Error("Device storage unavailable"));
      work(tx.objectStore(STORE),value=>{result=value;});
    });
  } finally { db.close(); }
}
export async function readDevice(scope) {
  if (!scope) return null;
  const identity=await deviceIdentity(scope);
  return transaction("readonly",(store,result)=>{
    const r=store.get(SLOT);
    r.onsuccess=()=>{
      const v=r.result;
      result(v?.identity===identity && Number.isFinite(v.expires) && v.expires>Date.now() &&
        v.key?.type==="secret" && v.key.extractable===false && v.key.algorithm?.name==="HMAC" ? v : null);
    };
  });
}
export async function saveDevice(scope,key) {
  if (!scope || key?.type!=="secret" || key.extractable!==false) throw new Error("Invalid device credential");
  const identity=await deviceIdentity(scope);
  return transaction("readwrite",store=>store.put({identity,key,expires:Date.now()+TTL},SLOT));
}
export async function forgetDevice(scope) {
  if (!scope) return;
  const identity=await deviceIdentity(scope);
  return transaction("readwrite",store=>{
    const r=store.get(SLOT);
    r.onsuccess=()=>{ if(r.result?.identity===identity) store.delete(SLOT); };
  });
}
