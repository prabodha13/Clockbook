import { useEffect, useState } from 'react';
import { TrendingUp } from 'lucide-react';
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
    const token = getToken();
    setBusy(true); setError('');
    try {
      const row = await api.setPersonalUtilisationVisibility(memberId, next);
      if (getToken() !== token) return;
      setEnabled(row.enabled);
      window.dispatchEvent(new CustomEvent("clockbook-utilisation-visibility", {detail: {memberId, enabled: row.enabled}}));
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

export function UtilisationBar({ name, metric, partial, dayClosed = false, compact = false }) {
  if (!metric) return null;
  const billable = name === 'Billable utilisation';
  const targetLabel = billable ? 'Minimum target' : 'Target';
  const progressLabel = billable ? 'of minimum target' : 'of target';
  const achieved = metric.target_achieved;
  const width = achieved == null ? 0 : Math.max(0, Math.min(100, achieved));
  const applicable = metric.target_seconds > 0 && metric.progress_seconds != null;
  const remaining = applicable ? Math.max(0, metric.target_seconds - metric.progress_seconds) : null;
  const excess = applicable ? Math.max(0, metric.progress_seconds - metric.target_seconds) : 0;
  const met = applicable && remaining === 0;
  const varianceClass = !applicable ? undefined : met ? 'cb-utilisation-met' : dayClosed ? 'cb-utilisation-shortfall' : 'cb-utilisation-pending';
  const varianceTime = seconds => seconds < 30 && seconds > 0 ? '<1m' : fmt(seconds);
  const varianceLabel = !applicable ? 'No applicable target' : excess > 0 ? `Variance: +${varianceTime(excess)} · ${targetLabel} exceeded` : met ? `Variance: 0m · ${targetLabel} achieved` : `Variance: −${varianceTime(remaining)}`;
  return <div className={`cb-personal-metric${compact ? ' cb-personal-metric-compact' : ''}`}>
    <div className="cb-personal-metric-line"><strong>{name}</strong><span className="cb-hint">{targetLabel}: {pct(metric.expected_utilisation)}</span></div>
    {compact && <div className="cb-personal-metric-line cb-personal-actual-line">
      <div className="cb-personal-actual-value"><strong className="cb-mono">{pct(metric.utilisation)}</strong><span className="cb-hint">Actual utilisation</span></div>
      <span className="cb-hint cb-personal-target-progress">{achieved == null ? 'Target progress: N/A' : `${pct(achieved)} ${progressLabel}`}</span>
    </div>}
    <div className="cb-personal-track" role="progressbar" aria-label={`${name} ${progressLabel === 'of target' ? 'target' : 'minimum target'} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={achieved == null ? undefined : width} aria-valuetext={achieved == null ? 'No applicable target' : `${pct(achieved)} ${progressLabel} achieved`}>
      <div className="cb-personal-fill" style={{width:`${width}%`}}>
        {!compact && <strong className="cb-personal-value cb-mono" aria-hidden="true">{achieved == null ? 'N/A' : `${pct(achieved)} ${progressLabel}`}</strong>}
      </div>
    </div>
    <div className="cb-personal-metric-line cb-hint"><span>{fmt(metric.progress_seconds)} / {fmt(metric.target_seconds)}</span><span className={varianceClass}>{varianceLabel}</span></div>
    {!compact && <div className="cb-hint cb-utilisation-actual">Actual utilisation: {pct(metric.utilisation)}</div>}
    {partial && <div className="cb-hint">Configured target days only</div>}
  </div>;
}

// Keep the snapshot in App, not in the dashboard route. The authenticated token
// identifies the workspace session; never persist personal figures in browser storage.
export function usePersonalUtilisation(memberId, active) {
  const token = memberId ? getToken() : null;
  const [snapshot, setSnapshot] = useState(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    setSnapshot(null);
  }, [token, memberId]);
  useEffect(() => {
    if (!token || !memberId) return;
    const changed = event => {
      if (event.detail?.memberId !== memberId || getToken() !== token) return;
      setSnapshot({token, memberId, enabled: event.detail.enabled === true, data: null});
      setRevision(value => value + 1);
    };
    window.addEventListener('clockbook-utilisation-visibility', changed);
    return () => window.removeEventListener('clockbook-utilisation-visibility', changed);
  }, [token, memberId]);
  useEffect(() => {
    if (!token || !memberId || !active) return;
    let live = true, pending = false, interval = null;
    const refresh = async () => {
      if (!live || pending || getToken() !== token || document.hidden) return;
      pending = true;
      try {
        const next = await api.getMyUtilisation();
        if (!live || getToken() !== token) return;
        setSnapshot({token, memberId, enabled: next.enabled === true, data: next.enabled ? next : null});
        if (next.enabled && interval === null) interval = setInterval(refresh, 60000);
        if (!next.enabled && interval !== null) { clearInterval(interval); interval = null; }
      } catch (error) {
        if (!live || getToken() !== token) return;
        // Fail closed on errors. Reserve the known panel space for transient failures,
        // but never display old figures following a failed access check.
        setSnapshot(old => old?.token === token && old?.memberId === memberId && error?.status !== 401 && error?.status !== 403
          ? {...old, data: null, unavailable: true} : null);
      } finally { pending = false; }
    };
    refresh();
    const onVisible = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { live = false; if (interval !== null) clearInterval(interval); document.removeEventListener('visibilitychange', onVisible); };
  }, [token, memberId, active, revision]);
  return token && snapshot?.token === token && snapshot?.memberId === memberId ? snapshot : null;
}

export default function PersonalUtilisation({ snapshot, memberName }) {
  const [period, setPeriod] = useState('today');
  const heading = memberName ? `${memberName.split(/\s+/)[0]}'s utilisation` : 'My utilisation';
  if (!snapshot?.enabled) return null;
  const data = snapshot.data;
  if (!data) return <section className="cb-personal-utilisation" aria-label={heading} aria-busy={!snapshot.unavailable}>
    <div className="cb-personal-heading"><strong className="cb-personal-heading-title"><TrendingUp size={17} aria-hidden="true"/>{heading}</strong></div>
    {snapshot.unavailable ? <div className="cb-hint" role="status">Utilisation temporarily unavailable</div> : memberName ? <TeamUtilisationSkeleton/> : <div className="cb-hint" role="status">Loading utilisation…</div>}
  </section>;
  const summary = data[period];
  if (!summary) return null;
  return <section className="cb-personal-utilisation" aria-label={heading} data-tour="personal-utilisation">
    <div className="cb-personal-heading">
      <strong className="cb-personal-heading-title"><TrendingUp size={17} aria-hidden="true"/>{heading}</strong>
      <div className="cb-personal-period" role="group" aria-label="Utilisation period">
        {[['today','Today'],['week','Week to date']].map(([key,label]) => <button key={key} type="button" className={`cb-btn cb-btn-sm${period === key ? ' cb-btn-primary' : ''}`} aria-pressed={period === key} onClick={() => setPeriod(key)}>{label}</button>)}
      </div>
    </div>
    {summary.has_capacity ? <div className={`cb-personal-grid${summary.billable ? '' : ' cb-personal-grid-single'}`}>
      <UtilisationBar compact name="Overall utilisation" metric={summary.overall} dayClosed={data.day_closed === true}/>
      <UtilisationBar compact name="Billable utilisation" metric={summary.billable} partial={summary.partial_billable_target} dayClosed={data.day_closed === true}/>
    </div> : <div className="cb-hint">No scheduled capacity for this period.</div>}
    {data.capacity_may_be_incomplete && <div className="cb-hint">Leave or public holiday adjustments may be incomplete.</div>}
    {!memberName && <div className="cb-hint">Consistent utilisation and accurate time recording are expected. Unexplained gaps in working time may be subject to management review.</div>}
  </section>;
}


// Scoped, read-only team aggregates; never retain results across sessions or demo scopes.
export function useTeamUtilisation(scope, active, demoAdmin) {
  const token = active ? getToken() : null;
  const [snapshot, setSnapshot] = useState(null);
  useEffect(() => {
    setSnapshot(null);
    if (!active || !token) return;
    let live = true, pending = false;
    const refresh = async () => {
      if (!live || pending || document.hidden || getToken() !== token) return;
      pending = true;
      try {
        const data = await api.getTeamUtilisation(demoAdmin);
        if (live && getToken() === token) setSnapshot({token, scope, members: data.members || {}});
      } catch {
        if (live && getToken() === token) setSnapshot({token, scope, unavailable: true});
      } finally { pending = false; }
    };
    refresh();
    const timer = setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', refresh);
    return () => { live = false; clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [scope, active, demoAdmin, token]);
  return active && token && snapshot?.scope === scope && snapshot?.token === token ? snapshot : null;
}

export function TeamUtilisationBars({ data, period }) {
  const summary = data?.[period];
  if (!summary) return null;
  return <div className="cb-team-utilisation">
    {summary.has_capacity ? <div className="cb-personal-grid">
      <UtilisationBar name="Overall utilisation" compact metric={summary.overall} dayClosed={data.day_closed === true}/>
      <UtilisationBar name="Billable utilisation" compact metric={summary.billable} partial={summary.partial_billable_target} dayClosed={data.day_closed === true}/>
    </div> : <div className="cb-hint">No scheduled capacity for this period.</div>}
    {data.capacity_may_be_incomplete && <div className="cb-hint">Leave or public holiday adjustments may be incomplete.</div>}
  </div>;
}

// Match the existing shimmer treatment while keeping loading content below the staff row.
export function TeamUtilisationSkeleton() {
  return <div className="cb-team-utilisation" role="status" aria-label="Loading team utilisation" aria-busy="true">
    <div className="cb-personal-grid" aria-hidden="true">
      {[0, 1].map(key => <div className="cb-personal-metric cb-personal-metric-compact" key={key}>
        <div className="cb-personal-metric-line"><div className="cb-skeleton-bar cb-util-skeleton-title"/><div className="cb-skeleton-bar cb-util-skeleton-target"/></div>
        <div className="cb-personal-metric-line cb-personal-actual-line"><div className="cb-skeleton-bar cb-util-skeleton-actual"/><div className="cb-skeleton-bar cb-util-skeleton-target"/></div>
        <div className="cb-skeleton-bar cb-util-skeleton-track"/>
        <div className="cb-personal-metric-line"><div className="cb-skeleton-bar cb-util-skeleton-meta"/><div className="cb-skeleton-bar cb-util-skeleton-meta"/></div>
      </div>)}
    </div>
  </div>;
}
