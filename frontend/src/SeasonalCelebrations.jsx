import { useEffect, useState, useRef } from "react";
import { createPortal } from "react-dom";
import { X, Snowflake, ChevronDown } from "lucide-react";
import { userLocalClock } from "./DashboardEnhancements.jsx";
import "./seasonalCelebrations.css";
import { api } from "./api.js";

export const SEASONS = {
  halloween: { label: "Halloween", title: "Happy Halloween", message: "May your day bring a little mystery, plenty of laughter, and no frightening deadlines.", symbol: "🎃" },
  christmas: { label: "Christmas", title: "Merry Christmas", message: "Wishing you a peaceful festive season filled with warmth, gratitude, and joyful moments.", symbol: "🎄" },
  yearend: { label: "Year End", title: "Thank you for a wonderful year", message: "Here's to the people, progress, and meaningful moments that made this year memorable.", symbol: "✨" },
  newyear: { label: "New Year", title: "Happy New Year", message: "Wishing you a fresh year of opportunity, growth, and shared success.", symbol: "✨" },
};

export function seasonalOccasions(clock, prefs = {}) {
  const year = clock.year;
  const today = clock.dayKey || `${year}-${String(clock.month).padStart(2, "0")}-${String(clock.day).padStart(2, "0")}`;
  const halloween = new Date(Date.UTC(year, 9, 31));
  while (halloween.getUTCDay() === 0 || halloween.getUTCDay() === 6) halloween.setUTCDate(halloween.getUTCDate() + 1);
  const result = [];
  if (today === halloween.toISOString().slice(0, 10)) result.push("halloween");
  if (clock.month === 12 && clock.day >= 24 && clock.day <= 26) result.push("christmas");
  if (today === (prefs.yearend_dates?.[year] || `${year}-12-31`)) result.push("yearend");
  if (today === (prefs.newyear_dates?.[year] || `${year}-01-01`)) result.push("newyear");
  return result;
}
// Decorative only: use the same local December date window as snowfall.
export function SeasonalLogoHat({ now, timezoneName }) {
  if (userLocalClock(new Date(now), timezoneName).month !== 12) return null;
  return <svg className="cb-season-logo-hat" viewBox="0 0 64 48" aria-hidden="true" focusable="false">
    <path d="M13 37 C8 23 15 8 29 5 C42 2 51 13 57 24 L21 42 Z" fill="#c52232" stroke="#a71929" strokeWidth="1.3" strokeLinejoin="round"/>
    <path d="M13 37 C10 22 19 11 31 9 C21 17 23 25 24 32 Z" fill="#e84a4d"/>
    <path d="M17 32 Q35 20 54 20 Q59 20 60 25 L61 28 Q61 32 56 33 Q37 34 24 44 Q20 46 17 42 L14 38 Q12 34 17 32 Z" fill="#fffdf8" stroke="#d9d7d2" strokeWidth="1.2"/>
    <circle cx="10" cy="38" r="8" fill="#fffdf8" stroke="#d9d7d2" strokeWidth="1.2"/>
  </svg>;
}
const storageKey = (user, workspaceId, suffix) => `clockbook:seasonal:${workspaceId || user.tenant_id || "workspace"}:${user.id}:${suffix}`;
export function SeasonalCelebration({ occasion, name, logo, onClose }) {
  const modalRef = useRef(null);
  const previous = useRef(null);
  const item = SEASONS[occasion];
  useEffect(() => {
    previous.current = document.activeElement;
    modalRef.current?.focus();
    function onKey(e) {
      if (e.key === "Escape") onClose();
      if (e.key !== "Tab" || !modalRef.current) return;
      const buttons = Array.from(modalRef.current.querySelectorAll("button:not(:disabled)"));
      if (!buttons.length) return;
      if (e.shiftKey && document.activeElement === buttons[0]) { e.preventDefault(); buttons[buttons.length - 1].focus(); }
      if (!e.shiftKey && document.activeElement === buttons[buttons.length - 1]) { e.preventDefault(); buttons[0].focus(); }
    }
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); previous.current?.focus?.(); };
  }, [onClose]);
  if (!item) return null;
  return createPortal(<div className="cb-season-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <section className={`cb-season-modal cb-season-${occasion}`} role="dialog" aria-modal="true" aria-labelledby="cb-season-title" ref={modalRef} tabIndex={-1}>
      <button className="cb-season-close" aria-label="Close seasonal greeting" onClick={onClose}><X size={19}/></button>
      {logo && <img className="cb-season-logo" src={logo} alt="Workspace logo"/>}
      <div className="cb-season-illustration" aria-hidden="true">{item.symbol}</div>
      <div className="cb-season-eyebrow">A SEASONAL WISH FROM YOUR WORKSPACE</div>
      <h2 id="cb-season-title">{item.title}{occasion !== "yearend" ? `, ${name}!` : ""}</h2>
      <p>{item.message}</p>
      <button className="cb-season-continue" onClick={onClose}>Continue to ClockBook</button>
    </section>
  </div>, document.body);
}
const SEASON_DEFAULTS = { halloween: true, christmas: true, yearend: true, newyear: true, snow: true, yearend_dates: {}, newyear_dates: {} };
const snowKey = (user, workspaceId) => storageKey(user, workspaceId, "snow-opt-out");
function Snowflakes({ subtle = false, preview = false }) {
  const continuous = subtle && !preview;
  const count = continuous ? 12 : 30;
  return <div className={`cb-season-snow ${subtle ? "cb-season-snow-subtle" : ""} ${preview ? "cb-season-snow-preview" : ""}`} aria-hidden="true">{Array.from({ length: count }, (_, i) => <span key={i} style={{ left: `${continuous ? (i % 2 === 0 ? 2 + Math.floor(i / 2) * 2.6 : 83 + Math.floor(i / 2) * 2.6) : 3 + (i * 37 % 94)}%`, animationDelay: `${-i * 1.8}s`, animationDuration: `${(continuous ? 22 : 16) + i % 7 * 3}s` }}>❄</span>)}</div>;
}
// Mount only when snowfall is enabled, so settings loading cannot consume the intro.
function DashboardSnowfall() {
  const [reducedSnow, setReducedSnow] = useState(false);
  useEffect(() => {
    const timeout = window.setTimeout(() => setReducedSnow(true), 30000);
    return () => window.clearTimeout(timeout);
  }, []);
  return <Snowflakes subtle={reducedSnow}/>;
}
export function SnowfallPreview({ onClose }) {
  const [reducedSnow, setReducedSnow] = useState(false);
  useEffect(() => {
    const timeout = window.setTimeout(() => setReducedSnow(true), 30000);
    return () => window.clearTimeout(timeout);
  }, []);
  return <><Snowflakes preview subtle={reducedSnow}/><div className="cb-snow-preview-control"><button type="button" className="cb-btn cb-btn-primary" onClick={onClose}>Close snowfall preview</button></div></>;
}
export function SeasonalExperience({ user, workspaceId, logo = "", now, birthdayIsOpen = false, preview = null, onPreviewClose }) {
  const clock = userLocalClock(new Date(now), user.timezone_name);
  const [dismissed, setDismissed] = useState({});
  const [prefs, setPrefs] = useState(null);
  const [optOut, setOptOut] = useState(false);
  const keyForOccasion = occasion => storageKey(user, workspaceId, `ack:${clock.year}:${occasion}`);
  const occasion = prefs && seasonalOccasions(clock, prefs).find(item => {
    const key = keyForOccasion(item);
    if (!prefs[item] || dismissed[key]) return false;
    try { return localStorage.getItem(key) !== "1"; } catch { return true; }
  });
  useEffect(() => {
    let active = true;
    api.getSeasonalSettings().then(data => { if (active) setPrefs({ ...SEASON_DEFAULTS, ...data }); }).catch(() => { if (active) setPrefs(null); });
    const refresh = () => api.getSeasonalSettings().then(data => { if (active) setPrefs({ ...SEASON_DEFAULTS, ...data }); }).catch(() => {});
    window.addEventListener("clockbook-seasonal-settings", refresh);
    return () => { active = false; window.removeEventListener("clockbook-seasonal-settings", refresh); };
  }, [workspaceId, user.tenant_id]);
  useEffect(() => { try { setOptOut(localStorage.getItem(snowKey(user, workspaceId)) === "1"); } catch { setOptOut(false); } }, [workspaceId, user.id]);
  const showSnow = clock.month === 12 && prefs?.snow && !optOut;
  const activeModal = preview || (!birthdayIsOpen && occasion && prefs?.[occasion] ? occasion : null);
  function dismiss() {
    if (preview) { onPreviewClose?.(); return; }
    const acknowledged = keyForOccasion(occasion);
    setDismissed(old => ({ ...old, [acknowledged]: true }));
    try { localStorage.setItem(acknowledged, "1"); } catch { /* presentation must not prevent working */ }
  }
  return <>
    {showSnow && <DashboardSnowfall key={storageKey(user, workspaceId, clock.dayKey)}/>}
    {showSnow && <button className="cb-snow-optout" type="button" onClick={() => { try { localStorage.setItem(snowKey(user, workspaceId), "1"); } catch {} setOptOut(true); }}>Hide snow</button>}
    {clock.month === 12 && prefs?.snow && optOut && <button className="cb-snow-optout" type="button" onClick={() => { try { localStorage.removeItem(snowKey(user, workspaceId)); } catch {} setOptOut(false); }}>Show snow</button>}
    {activeModal && <SeasonalCelebration occasion={activeModal} name={(user.name || "there").trim().split(/\s+/)[0]} logo={logo} onClose={dismiss}/>}
  </>;
}
export function SeasonalSettings({ demoReadOnly = false, workspaceId, user }) {
  const [prefs, setPrefs] = useState(SEASON_DEFAULTS);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [year, setYear] = useState(() => userLocalClock(new Date(), user?.timezone_name).year);
  useEffect(() => { let live = true; setLoaded(false); setError(""); api.getSeasonalSettings().then(v => { if (live) { setPrefs({ ...SEASON_DEFAULTS, ...v }); setLoaded(true); } }).catch(e => { if (live) setError(e.message); }); return () => { live = false; }; }, [workspaceId]);
  async function update(field, checked) {
    if (demoReadOnly || !loaded || saving) return;
    const next = { ...prefs, [field]: checked };
    setSaving(true); setError("");
    try { const saved = await api.updateSeasonalSettings(next); setPrefs(saved); window.dispatchEvent(new Event("clockbook-seasonal-settings")); }
    catch (e) { setError(e.message); } finally { setSaving(false); }
  }
  return <details className="cb-tmpl-card cb-perspective-manager cb-season-settings">
    <summary className="cb-perspective-manager-toggle">Seasonal celebrations <ChevronDown size={18}/></summary>
    {demoReadOnly && <p className="cb-hint" role="status">Admin Demo View: read-only preview. Workspace settings cannot be changed here.</p>}
    <p className="cb-hint">Workspace-wide controls. Staff can individually hide December snowfall on their dashboard.</p>
    {Object.entries({ halloween: "Halloween", christmas: "Christmas", yearend: "Year End", newyear: "New Year", snow: "December snowfall" }).map(([id, label]) => <label key={id}><input type="checkbox" disabled={!loaded || saving || demoReadOnly} checked={prefs[id]} onChange={e => update(id, e.target.checked)}/> Enable {label}</label>)}
    <p className="cb-hint">Halloween moves to Monday when October 31 falls on a weekend. Birthday celebrations follow the same weekend rule.</p>
    <label>Celebration year <select className="cb-select" value={year} onChange={e => setYear(Number(e.target.value))}>{Array.from({length: 7}, (_, i) => userLocalClock(new Date(), user?.timezone_name).year - 1 + i).map(y => <option key={y} value={y}>{y}</option>)}</select></label>
    {[ ["yearend", "Year End", "12-31"], ["newyear", "New Year", "01-01"] ].map(([id, label, fallback]) => {
      const field = `${id}_dates`;
      const custom = prefs[field]?.[year];
      return <div key={id} style={{display:"grid", gap:6, marginTop:8}}>
        <label>{label} display date <input className="cb-input" type="date" min={`${year}-01-01`} max={`${year}-12-31`} value={custom || `${year}-${fallback}`} disabled={!loaded || saving || demoReadOnly || !prefs[id]} onChange={e => { const value = e.target.value; if (value && value.startsWith(`${year}-`)) update(field, {...prefs[field], [year]: value}); }}/></label>
        {custom && <button type="button" className="cb-btn cb-btn-sm" disabled={!loaded || saving || demoReadOnly} onClick={() => { const dates = {...prefs[field]}; delete dates[year]; update(field, dates); }}>Restore default</button>}
      </div>;
    })}
    {error && <div role="alert" className="cb-error">{error}</div>}
  </details>;
}
