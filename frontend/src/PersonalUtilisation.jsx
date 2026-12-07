import { useEffect, useState } from 'react';
import { api, getToken } from './api.js';
import './personalUtilisation.css';

const fmt = seconds => {
  if (seconds == null) return 'N/A';
  const minutes = Math.round(seconds / 60);
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
};
const pct = value => value == null ? 'N/A' : `${Number(value).toFixed(1)}%`;

// Visibility is saved independently of effective-dated utilisation targets.
export function PersonalUtilisationVisibility({ memberId }) {
  const [enabled, setEnabled] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setEnabled(null); setError('');
    api.getPersonalUtilisationVisibility(memberId).then(row => {
      if (live) setEnabled(row.enabled);
    }).catch(() => { if (live) setError('Unable to load dashboard visibility. Reopen the settings to retry.'); });
    return () => { live = false; };
  }, [memberId]);
  const toggle = async next => {
    setBusy(true); setError('');
    try {
      const row = await api.setPersonalUtilisationVisibility(memberId, next);
      setEnabled(row.enabled);
    } catch (e) { setError(e.message || 'Unable to save dashboard visibility.'); }
    finally { setBusy(false); }
  };
  return <div className="cb-personal-visibility">
    <label><input type="checkbox" checked={enabled === true} disabled={enabled === null || busy} onChange={e => toggle(e.target.checked)}/> Show utilisation on employee dashboard</label>
    <div className="cb-hint">Displays only this employee's daily and weekly utilisation. This setting saves immediately and does not alter target history.</div>
    {busy && <div className="cb-hint" role="status">Saving visibility…</div>}
    {error && <div className="cb-hint" role="alert">{error}</div>}
  </div>;
}

function UtilisationBar({ name, metric, partial }) {
  if (!metric) return null;
  const achieved = metric.target_achieved;
  const width = achieved == null ? 0 : Math.max(0, Math.min(100, achieved));
  return <div className="cb-personal-metric">
    <div className="cb-personal-metric-line"><strong>{name}</strong><strong className="cb-mono cb-personal-value">{pct(metric.utilisation)}</strong></div>
    <div className="cb-personal-track" role="progressbar" aria-label={`${name} target progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={achieved == null ? undefined : width} aria-valuetext={achieved == null ? 'No applicable target' : `${pct(achieved)} of target achieved`}>
      <div className="cb-personal-fill" style={{width:`${width}%`}}/>
    </div>
    <div className="cb-personal-metric-line cb-hint"><span>{fmt(metric.progress_seconds)} / {fmt(metric.target_seconds)}</span><span>Target: {pct(metric.expected_utilisation)}</span></div>
    <div className="cb-hint">{achieved == null ? 'No applicable target' : `${pct(achieved)} of target achieved`}{partial ? ' · Configured target days only' : ''}</div>
  </div>;
}

// The session selects the membership; no employee selector or team data is used.
export default function PersonalUtilisation({ activityKey }) {
  const [data, setData] = useState(null);
  const [period, setPeriod] = useState('today');
  const [enabled, setEnabled] = useState(null);
  useEffect(() => {
    let live = true, pending = false, interval = null;
    const token = getToken();
    const refresh = async () => {
      if (!live || pending || getToken() !== token || document.hidden) return;
      pending = true;
      try {
        const next = await api.getMyUtilisation();
        if (!live || getToken() !== token) return;
        setEnabled(next.enabled === true);
        setData(next.enabled ? next : null);
        if (next.enabled && interval === null) interval = setInterval(refresh, 60000);
        if (!next.enabled && interval !== null) { clearInterval(interval); interval = null; }
      } catch {
        // Fail closed: never keep displaying figures after an unsuccessful access check.
        if (live && getToken() === token) setData(null);
      } finally { pending = false; }
    };
    refresh();
    const onVisible = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { live = false; if (interval !== null) clearInterval(interval); document.removeEventListener('visibilitychange', onVisible); };
  }, [activityKey]);
  if (!enabled || !data) return null;
  const summary = data[period];
  if (!summary) return null;
  return <section className="cb-personal-utilisation" aria-label="My utilisation">
    <div className="cb-personal-heading">
      <strong>My utilisation</strong>
      <div className="cb-personal-period" role="group" aria-label="Utilisation period">
        {[['today','Today'],['week','Week to date']].map(([key,label]) => <button key={key} type="button" className={`cb-btn cb-btn-sm${period === key ? ' cb-btn-primary' : ''}`} aria-pressed={period === key} onClick={() => setPeriod(key)}>{label}</button>)}
      </div>
    </div>
    {summary.has_capacity ? <div className="cb-personal-grid">
      <UtilisationBar name="Overall utilisation" metric={summary.overall}/>
      <UtilisationBar name="Billable utilisation" metric={summary.billable} partial={summary.partial_billable_target}/>
    </div> : <div className="cb-hint">No scheduled capacity for this period.</div>}
    {data.capacity_may_be_incomplete && <div className="cb-hint">Leave or public holiday adjustments may be incomplete.</div>}
  </section>;
}
