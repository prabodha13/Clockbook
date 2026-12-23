import GoogleCalendarPage from "./GoogleCalendarPage.jsx";
import {googleMeetHref} from "./calendarView.js";
import PlannerDurationFields,{PlannerEstimatedEnd} from './PlannerDurationFields.jsx';
import PlannerReminder from './PlannerReminder.jsx';
import WorkScheduleSettings from "./WorkScheduleSettings.jsx";
import RecoveryNotificationSettings from "./RecoveryNotificationSettings.jsx";
import {meetingPromptBlocked,meetingReminderExpired,reserveMeetingTab,closeMeetingTab,finishMeetingJoin,meetingTimeLabel} from "./meetingPromptPriority.js";
import {validRecoveryRepeat,recoveryRepeatDelivery,recoveryNotificationOptions,canRepeatRecoveryNotification} from "./recoveryNotifications.js";
import {clockLabel,parseClock,durationFromParts,meetingConflict,MEETING_CONFLICT_MESSAGE} from './workweekCalendar.js';
import Workweek,{PlannerLoadingSkeleton} from "./Workweek.jsx";
import { navigationScope, allowedNavigationPage, readNavigation, saveNavigation, clearNavigation } from "./navigationMemory.js";
import { visibleToday } from "./workweekDates.js";
import Planner from "./Planner.jsx";
import { clientGroupKey, collapsedGroupTasks, groupQueuedTasks, indexQueuedPlannerWork, matchesDashboardSearch, queueWorkProgress, readQueueExpansion, saveQueueExpansion } from "./dashboardTodoGroups.js";
import { dashboardDemoScope, resolveFocusedDashboardMember } from "./dashboardDemoScope.js";
import { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef, Fragment } from "react";
import { createPortal } from "react-dom";
import ActivityTimeTrends, { UtilisationField } from "./ActivityTimeTrends.jsx";
import PersonalUtilisation, { usePersonalUtilisation, useTeamUtilisation, TeamUtilisationBars, TeamUtilisationSkeleton } from "./PersonalUtilisation.jsx";
import ClientWorkloadReportView from "./ClientWorkloadReport.jsx";
import { groupReportModes, auditPodOptions, auditMembersForPod, filterAuditRecords, groupAuditActivity } from "./reportPresentation.js";
import {
  Clock, Play, Pause, Plus, X, Trash2, Download, Copy,
  ChevronDown, ChevronUp, ChevronLeft, ChevronRight, Building2, LayoutDashboard, ListTree, FileSpreadsheet, Users, UserRound, ListTodo, LayoutGrid,
  CheckCircle2, Check, StickyNote, ClipboardList, LogOut, Settings, RotateCcw,
  Calendar as CalendarIcon, Video, Edit3, Ban, MoreVertical, HeartHandshake, Search, HelpCircle,
  Mail, Lock, Eye, EyeOff, ShieldCheck, GraduationCap, BookOpen, ExternalLink,
  PanelLeftClose, PanelLeftOpen, Workflow, BarChart3, CalendarDays, AlarmClock,
} from "lucide-react";
import KarbonPlannerSettings from "./KarbonPlannerSettings.jsx";
import McpSettings, {McpEnrollmentNotice} from "./McpSettings.jsx";
import { api, downloadCsvFile, fetchCsvText, getToken, setToken, clearToken } from "./api.js";
import QuickSwitchSetup, { useQuickSwitch } from "./QuickSwitch.jsx";
import { quickSwitchRows, quickSwitchEligible, isWindowsQuickSwitchPlatform } from "./quickSwitch.js";
import { createKarbonPilotBridge, checkPilotLocalLease } from "./karbonPilotBridge.js";
import { ENGLISH_WORDS_RAW } from "./spellcheckDictionary.js";
import { userLocalClock, greetingForHour, PerspectiveCard, HolidayAnnouncement, BirthdayCelebration, useBirthday, BirthdayPreferences, PerspectiveManager, BirthdayWishManager } from "./DashboardEnhancements.jsx";
import { SEASONS, SeasonalLogoHat, SnowfallPreview, SeasonalExperience, SeasonalCelebration, SeasonalSettings } from "./SeasonalCelebrations.jsx";

const CLOCKBOOK_SPELLCHECK_WORDS = new Set([
  "clockbook", "karbon", "xero", "brightpay", "brightbooks", "brightbook", "dext", "calamari",
  "shopify", "sumup", "revolut", "modulr", "cloudpay", "webflow", "skytab", "shift4",
  "ros", "cro", "rbo", "vies", "rtd", "intrastat", "rct", "pswt", "eori", "prsa", "paye",
  "prsi", "bik", "sepa", "vat", "xbrl", "ixbrl", "ct1", "frs", "saas", "oauth", "api",
  "csv", "pdf", "aws", "postgresql", "postgres", "fastapi", "uvicorn", "sqlalchemy", "github",
  "google", "microsoft", "dropbox", "sharepoint", "onedrive", "slack", "fireflies", "cognito",
  "notion", "docusign", "wise", "stripe", "worldpay", "amazon", "payroll", "bookkeeping",
  "timesheet", "timesheets", "workflow", "workflows", "superadmin", "admin", "billable",
  // Common accounting, tax, compliance and day-to-day work vocabulary. These are kept
  // locally so ClockBook does not depend on the browser dictionary for normal business English.
  "revenue", "revenues", "letter", "letters", "review", "reviewed", "reviewing", "reviews",
  "return", "returns", "file", "filed", "filing", "files", "reconcile", "reconciled",
  "reconciling", "reconciliation", "submit", "submitted", "submitting", "submission",
  "prepare", "prepared", "preparing", "preparation", "complete", "completed", "completing",
  "finalise", "finalised", "finalising", "finalize", "finalized", "finalizing",
  "accounts", "accounting", "accountant", "accountants", "audit", "audited", "auditing",
  "tax", "taxes", "taxation", "compliance", "corporation", "company", "companies",
  "client", "clients", "customer", "customers", "invoice", "invoices", "invoiced",
  "payment", "payments", "payable", "payables", "receivable", "receivables", "creditor",
  "creditors", "debtor", "debtors", "expense", "expenses", "income", "cost", "costs",
  "balance", "balances", "ledger", "ledgers", "journal", "journals", "bank", "banking",
  "pension", "pensions", "employee", "employees", "employer", "employers", "salary",
  "salaries", "bonus", "bonuses", "director", "directors", "shareholder", "shareholders",
  "share", "shares", "capital", "allowance", "allowances", "grant", "grants",
  "transaction", "transactions", "document", "documents", "schedule", "schedules",
  "query", "queries", "response", "responses", "draft", "drafted", "drafting",
  "approve", "approved", "approval", "update", "updated", "updating", "check", "checked",
  "checking", "prepare", "prepared", "reviewer", "manager", "management", "meeting",
  "meetings", "internal", "support", "training", "learning", "development", "period",
  "periods", "weekly", "fortnightly", "monthly", "quarterly", "yearly", "annual",
  "today", "tomorrow", "yesterday", "deadline", "deadlines", "note", "notes",
]);

const LOCAL_SPELL_WORDS = new Set(ENGLISH_WORDS_RAW.split("\n"));
for (const word of CLOCKBOOK_SPELLCHECK_WORDS) LOCAL_SPELL_WORDS.add(word);

let spellBuckets = null;
function getSpellBuckets() {
  if (spellBuckets) return spellBuckets;
  spellBuckets = new Map();
  for (const word of LOCAL_SPELL_WORDS) {
    if (!word || word.length < 2 || !/^[a-z]/.test(word)) continue;
    const key = `${word[0]}:${word.length}`;
    if (!spellBuckets.has(key)) spellBuckets.set(key, []);
    spellBuckets.get(key).push(word);
  }
  return spellBuckets;
}

function normalizeSpellWord(word) {
  return String(word || "")
    .replace(/[’]/g, "'")
    .replace(/^'+|'+$/g, "")
    .toLowerCase();
}

function looksLikeCodeOrAcronym(raw) {
  if (!raw) return true;
  if (/\d/.test(raw) || /[_/@\\]/.test(raw)) return true;
  if (raw.length <= 12 && raw === raw.toUpperCase() && /[A-Z]/.test(raw)) return true;
  // Mixed-case product/client codes (e.g. iXBRL, PayPal, ABCdE) are safer to leave alone.
  if (/[A-Z].*[A-Z]/.test(raw.slice(1))) return true;
  return false;
}

function isKnownSpellWord(raw, ignoredWords) {
  const word = normalizeSpellWord(raw);
  if (word.length < 3 || looksLikeCodeOrAcronym(raw)) return true;
  if (ignoredWords?.has(word) || LOCAL_SPELL_WORDS.has(word)) return true;
  if (word.endsWith("'s") && LOCAL_SPELL_WORDS.has(word.slice(0, -2))) return true;

  // The Hunspell dictionary already contains most inflections, but these conservative
  // fallbacks prevent ordinary forms from being over-flagged when only a root is present.
  const suffixes = [
    ["ies", "y"], ["ing", ""], ["ing", "e"], ["ed", ""], ["ed", "e"],
    ["es", ""], ["s", ""], ["ly", ""], ["er", ""], ["est", ""],
  ];
  for (const [suffix, replacement] of suffixes) {
    if (word.length > suffix.length + 2 && word.endsWith(suffix)) {
      const base = word.slice(0, -suffix.length) + replacement;
      if (LOCAL_SPELL_WORDS.has(base)) return true;
    }
  }
  return false;
}

function damerauDistanceAtMostTwo(a, b) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 2) return 3;
  const prevPrev = new Array(b.length + 1).fill(0);
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    let rowMin = cur[0];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        value = Math.min(value, prevPrev[j - 2] + 1);
      }
      cur[j] = value;
      rowMin = Math.min(rowMin, value);
    }
    if (rowMin > 2) return 3;
    for (let j = 0; j < prev.length; j += 1) prevPrev[j] = prev[j];
    prev = cur;
  }
  return prev[b.length] <= 2 ? prev[b.length] : 3;
}

function spellSuggestions(rawWord, limit = 3) {
  const word = normalizeSpellWord(rawWord);
  if (word.length < 3) return [];
  const buckets = getSpellBuckets();
  const candidates = [];
  for (let len = Math.max(2, word.length - 2); len <= word.length + 2; len += 1) {
    const bucket = buckets.get(`${word[0]}:${len}`) || [];
    for (const candidate of bucket) {
      const distance = damerauDistanceAtMostTwo(word, candidate);
      if (distance <= 2) candidates.push({ candidate, distance });
    }
  }
  candidates.sort((a, b) => a.distance - b.distance || Math.abs(a.candidate.length - word.length) - Math.abs(b.candidate.length - word.length) || a.candidate.localeCompare(b.candidate));
  return candidates.slice(0, limit).map((entry) => entry.candidate);
}

function spellTokens(text, ignoredWords) {
  const tokens = [];
  const re = /[A-Za-z][A-Za-z'’-]*/g;
  let match;
  while ((match = re.exec(text || ""))) {
    const raw = match[0];
    if (!isKnownSpellWord(raw, ignoredWords)) {
      tokens.push({ raw, normalized: normalizeSpellWord(raw), start: match.index, end: match.index + raw.length });
    }
  }
  return tokens;
}

function isSpellcheckElement(el) {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return false;
  if (el.disabled || el.readOnly) return false;
  if (el instanceof HTMLTextAreaElement) return true;
  const type = String(el.type || "text").toLowerCase();
  return type === "text" || type === "search";
}

function spellOverlayParts(text, issues) {
  if (!issues.length) return [{ text, misspelled: false, key: "all" }];
  const result = [];
  let cursor = 0;
  issues.forEach((issue, index) => {
    if (issue.start > cursor) result.push({ text: text.slice(cursor, issue.start), misspelled: false, key: `n-${index}` });
    result.push({ text: text.slice(issue.start, issue.end), misspelled: true, key: `e-${index}` });
    cursor = issue.end;
  });
  if (cursor < text.length) result.push({ text: text.slice(cursor), misspelled: false, key: "tail" });
  return result;
}

function LocalSpellcheckAssist() {
  const [active, setActive] = useState(null);
  const [selectedIssue, setSelectedIssue] = useState(null);
  const [ignoredWords, setIgnoredWords] = useState(() => new Set());
  const [revision, setRevision] = useState(0);

  const snapshotElement = useCallback((target) => {
    if (!isSpellcheckElement(target) || !document.body.contains(target)) return null;
    const text = target.value || "";
    const issues = spellTokens(text, ignoredWords);
    const rect = target.getBoundingClientRect();
    const style = window.getComputedStyle(target);
    return {
      element: target,
      text,
      issues,
      rect: { top: rect.top, left: rect.left, width: rect.width, height: rect.height, bottom: rect.bottom },
      scrollTop: target.scrollTop || 0,
      scrollLeft: target.scrollLeft || 0,
      style: {
        fontFamily: style.fontFamily,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        fontStyle: style.fontStyle,
        lineHeight: style.lineHeight === "normal" ? `${Math.round(parseFloat(style.fontSize || "16") * 1.2)}px` : style.lineHeight,
        letterSpacing: style.letterSpacing,
        textAlign: style.textAlign,
        paddingTop: style.paddingTop,
        paddingRight: style.paddingRight,
        paddingBottom: style.paddingBottom,
        paddingLeft: style.paddingLeft,
        whiteSpace: target instanceof HTMLTextAreaElement ? "pre-wrap" : "pre",
      },
    };
  }, [ignoredWords]);

  const issueAtSelection = useCallback((snapshot, target) => {
    if (!snapshot?.issues?.length) return null;
    const start = Number.isFinite(target.selectionStart) ? target.selectionStart : 0;
    const end = Number.isFinite(target.selectionEnd) ? target.selectionEnd : start;
    return snapshot.issues.find((issue) => (
      (end > start && issue.start < end && issue.end > start)
      || (start >= issue.start && start <= issue.end)
    )) || null;
  }, []);

  const openIssue = useCallback((target, event) => {
    const snapshot = snapshotElement(target);
    if (!snapshot) {
      setSelectedIssue(null);
      return;
    }
    setActive(snapshot);
    const issue = issueAtSelection(snapshot, target);
    if (!issue) {
      setSelectedIssue(null);
      return;
    }
    setSelectedIssue({
      ...issue,
      suggestions: spellSuggestions(issue.raw),
      anchor: { x: event.clientX, y: event.clientY },
      element: target,
    });
  }, [issueAtSelection, snapshotElement]);

  useEffect(() => {
    let frame = 0;
    const refresh = (target = document.activeElement) => {
      if (!isSpellcheckElement(target)) {
        setActive(null);
        setSelectedIssue(null);
        return;
      }
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const snapshot = snapshotElement(target);
        setActive(snapshot);
        if (!snapshot) setSelectedIssue(null);
      });
    };
    const onFocus = (event) => {
      setSelectedIssue(null);
      refresh(event.target);
    };
    const onInput = (event) => {
      if (!isSpellcheckElement(event.target)) return;
      setSelectedIssue(null);
      refresh(event.target);
    };
    const onScroll = (event) => {
      if (event.target === document || event.target === window || isSpellcheckElement(document.activeElement)) {
        setSelectedIssue(null);
        refresh(document.activeElement);
      }
    };
    const onResize = () => {
      setSelectedIssue(null);
      refresh(document.activeElement);
    };
    const onDoubleClick = (event) => {
      if (isSpellcheckElement(event.target)) openIssue(event.target, event);
    };
    const onPointerUp = (event) => {
      if ((event.pointerType === "touch" || event.pointerType === "pen") && isSpellcheckElement(event.target)) {
        openIssue(event.target, event);
      }
    };
    const onPointerDown = (event) => {
      if (event.target.closest?.('[data-clockbook-spell-popover="true"]')) return;
      if (selectedIssue && event.target !== selectedIssue.element) setSelectedIssue(null);
    };
    const onVisibilityChange = () => {
      if (document.hidden) setSelectedIssue(null);
    };
    const onWindowBlur = () => setSelectedIssue(null);
    const onKeyDown = (event) => {
      if (event.key === "Escape") setSelectedIssue(null);
    };

    document.addEventListener("focusin", onFocus, true);
    document.addEventListener("input", onInput, true);
    document.addEventListener("scroll", onScroll, true);
    document.addEventListener("dblclick", onDoubleClick, true);
    document.addEventListener("pointerup", onPointerUp, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("visibilitychange", onVisibilityChange);
    document.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", onResize);
    window.addEventListener("blur", onWindowBlur);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("focusin", onFocus, true);
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("dblclick", onDoubleClick, true);
      document.removeEventListener("pointerup", onPointerUp, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      document.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("blur", onWindowBlur);
    };
  }, [openIssue, revision, selectedIssue, snapshotElement]);

  useEffect(() => {
    const el = active?.element;
    if (!el) return undefined;
    const observer = new MutationObserver(() => {
      const rect = el.getBoundingClientRect();
      const hidden = !document.body.contains(el) || rect.width === 0 || rect.height === 0 || el.getClientRects().length === 0;
      if (hidden) {
        setActive(null);
        setSelectedIssue(null);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    return () => observer.disconnect();
  }, [active?.element]);

  const replaceIssue = useCallback((issue, replacement) => {
    const el = issue?.element || active?.element;
    if (!el || !document.body.contains(el)) {
      setSelectedIssue(null);
      return;
    }
    const current = el.value || "";
    const next = current.slice(0, issue.start) + replacement + current.slice(issue.end);
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) setter.call(el, next); else el.value = next;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.focus();
    const caret = issue.start + replacement.length;
    try { el.setSelectionRange(caret, caret); } catch (_) {}
    setSelectedIssue(null);
    setRevision((n) => n + 1);
  }, [active]);

  if (!active || !active.issues.length) return null;

  const overlayParts = spellOverlayParts(active.text, active.issues);
  const panelWidth = 340;
  const anchorX = selectedIssue?.anchor?.x ?? active.rect.left;
  const anchorY = selectedIssue?.anchor?.y ?? active.rect.bottom;
  const panelLeft = Math.max(8, Math.min(anchorX - 24, window.innerWidth - panelWidth - 8));
  const panelTop = anchorY > window.innerHeight - 150
    ? Math.max(8, anchorY - 112)
    : Math.min(window.innerHeight - 120, anchorY + 14);

  return createPortal(
    <>
      <div
        aria-hidden="true"
        style={{
          position: "fixed", zIndex: 9998, pointerEvents: "none", overflow: "hidden",
          top: active.rect.top, left: active.rect.left, width: active.rect.width, height: active.rect.height,
          boxSizing: "border-box", border: "1px solid transparent", borderRadius: 6,
          ...active.style,
          color: "transparent", background: "transparent",
        }}
      >
        <div style={{ transform: `translate(${-active.scrollLeft}px, ${-active.scrollTop}px)`, minWidth: "100%", whiteSpace: active.style.whiteSpace, overflowWrap: "break-word" }}>
          {overlayParts.map((part) => (
            <span
              key={part.key}
              style={part.misspelled ? { textDecorationLine: "underline", textDecorationStyle: "wavy", textDecorationColor: "#c62828", textDecorationThickness: "1.5px", textUnderlineOffset: "2px" } : undefined}
            >
              {part.text}
            </span>
          ))}
        </div>
      </div>
      {selectedIssue && (
        <div
          data-clockbook-spell-popover="true"
          role="dialog"
          aria-label="Spelling suggestions"
          style={{
            position: "fixed", zIndex: 9999, top: panelTop, left: panelLeft, width: panelWidth,
            background: "var(--surface, #fff)", color: "var(--ink, #1f2a24)", border: "1px solid var(--line, #d8ded9)",
            borderRadius: 10, boxShadow: "0 10px 28px rgba(0,0,0,.15)", padding: "11px 12px", fontSize: 13,
          }}
        >
          <div style={{ fontWeight: 700, marginBottom: 8 }}>Spelling suggestions</div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {selectedIssue.suggestions.length ? selectedIssue.suggestions.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => replaceIssue(selectedIssue, suggestion)}
                style={{
                  border: "1px solid var(--line, #d8ded9)", borderRadius: 7,
                  background: "var(--paper, #fff)", color: "inherit", padding: "6px 10px",
                  cursor: "pointer", font: "inherit", fontWeight: 600,
                }}
              >
                {suggestion}
              </button>
            )) : (
              <span style={{ color: "var(--ink-muted, #69736d)" }}>No close suggestion found.</span>
            )}
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setIgnoredWords((prev) => {
                  const next = new Set(prev);
                  next.add(selectedIssue.normalized);
                  return next;
                });
                setSelectedIssue(null);
              }}
              style={{
                marginLeft: "auto", border: "1px solid transparent", borderRadius: 7,
                background: "transparent", color: "var(--ink-muted, #69736d)",
                padding: "6px 8px", cursor: "pointer", font: "inherit",
              }}
            >
              Ignore
            </button>
          </div>
        </div>
      )}
    </>,
    document.body,
  );
}

const MEMBER_TINTS = ["#245C43", "#B5590F", "#5B6660", "#5C4A8C", "#8C2F3A", "#2E5C7A"];
const UNASSIGNED_CLIENT_ID = "__clockbook_unassigned__";

function isAdminRole(role) {
  return role === "admin" || role === "super_admin";
}

function StableSaaSTabs({ value, onChange, options, ariaLabel = "View" }) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 3,
        padding: 3,
        border: "1px solid var(--line)",
        borderRadius: 10,
        background: "var(--paper-soft)",
        width: "fit-content",
      }}
    >
      {options.map((option) => {
        const active = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option.value)}
            style={{
              height: 32,
              padding: "0 12px",
              border: "1px solid transparent",
              borderBottom: active ? "2px solid var(--green)" : "2px solid transparent",
              borderRadius: 7,
              background: "transparent",
              color: active ? "var(--ink)" : "var(--ink-muted)",
              font: "inherit",
              fontSize: 13,
              fontWeight: 600,
              lineHeight: 1,
              whiteSpace: "nowrap",
              cursor: "pointer",
              boxShadow: "none",
              transition: "color 140ms ease, border-color 140ms ease",
            }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function elapsedSeconds(task, nowMs) {
  let total = 0;
  for (const seg of task.segments || []) {
    const start = new Date(seg.start).getTime();
    const end = seg.end ? new Date(seg.end).getTime() : nowMs;
    total += Math.max(0, end - start) / 1000;
  }
  return total;
}

// Dashboard "Tracked today" is based on the actual work date of each timer segment,
// never the date the task happened to be submitted. This keeps an older entry that is
// completed/submitted today out of today's tracked-time totals. Use the tracked person's
// timezone so team rows are also evaluated against that person's real work date.
function elapsedSecondsToday(task, nowMs, member) {
  const timeZone = member?.timezone_name || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const todayKey = workDateKeyInTimeZone(new Date(nowMs), timeZone);
  let total = 0;
  for (const seg of task.segments || []) {
    if (!seg?.start || workDateKeyInTimeZone(seg.start, timeZone) !== todayKey) continue;
    const rawStart = new Date(seg.start).getTime();
    const rawEnd = seg.end ? new Date(seg.end).getTime() : nowMs;
    if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd)) continue;
    total += Math.max(0, Math.min(rawEnd, nowMs) - rawStart) / 1000;
  }
  return total;
}

function buildTrackedTotalBrowserSnapshot(tasks, member, capturedMs) {
  if (!member?.id || !member?.timezone_name) return null;
  const timeZone = member.timezone_name;
  const todayKey = workDateKeyInTimeZone(new Date(capturedMs), timeZone);
  const taskRows = [];
  let browserTotalSeconds = 0;
  for (const task of tasks || []) {
    if (task.owner_id !== member.id) continue;
    const segments = [];
    let taskSeconds = 0;
    for (let index = 0; index < (task.segments || []).length; index += 1) {
      const seg = task.segments[index];
      if (!seg?.start || workDateKeyInTimeZone(seg.start, timeZone) !== todayKey) continue;
      const rawStart = new Date(seg.start).getTime();
      const rawEnd = seg.end ? new Date(seg.end).getTime() : capturedMs;
      if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd) || rawStart >= capturedMs) continue;
      const seconds = Math.max(0, Math.min(rawEnd, capturedMs) - rawStart) / 1000;
      if (seconds <= 0) continue;
      segments.push({
        segment_index: index + 1,
        started_at: seg.start,
        ended_at: seg.end || null,
        source: seg.source || null,
        seconds,
      });
      taskSeconds += seconds;
    }
    if (!segments.length) continue;
    taskRows.push({
      task_id: task.id,
      task_name: task.name || "",
      client_name: task.client_name || "",
      seconds: taskSeconds,
      segments,
    });
    browserTotalSeconds += taskSeconds;
  }
  return {
    captured_at: new Date(capturedMs).toISOString(),
    timezone_name: timeZone,
    browser_total_seconds: browserTotalSeconds,
    tasks: taskRows,
  };
}

function formatHMS(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

function formatHM(totalSeconds) {
  const totalMinutes = Math.round(totalSeconds / 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h <= 0) return `${m}m`;
  return `${h}h ${m}m`;
}

function decimalHours(totalSeconds) {
  return (totalSeconds / 3600).toFixed(2);
}

function formatDate(iso) {
  if (!iso) return "none";
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function localWorkDateKey(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function workDateKeyInTimeZone(value, timeZone) {
  if (!value) return "";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone,
      year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(d);
    const get = (type) => parts.find((part) => part.type === type)?.value || "";
    const year = get("year");
    const month = get("month");
    const day = get("day");
    return year && month && day ? `${year}-${month}-${day}` : "";
  } catch {
    return localWorkDateKey(d.toISOString());
  }
}

function isToday(iso) {
  if (!iso) return false;
  const d = new Date(iso);
  const n = new Date();
  return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
}

// Start of the Monday to Sunday week containing d, at local midnight
function startOfWeek(d) {
  const date = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = date.getDay(); // 0 = Sunday
  const diff = day === 0 ? -6 : 1 - day;
  date.setDate(date.getDate() + diff);
  return date;
}

function localDayStart(y, m, d) {
  return new Date(y, m, d, 0, 0, 0, 0);
}
function localDayEnd(y, m, d) {
  return new Date(y, m, d, 23, 59, 59, 999);
}

function dateRangeForPreset(preset) {
  const now = new Date();
  let start, end;
  if (preset === "this_week") {
    start = startOfWeek(now);
    end = new Date(start); end.setDate(end.getDate() + 6);
  } else if (preset === "last_week") {
    start = startOfWeek(now); start.setDate(start.getDate() - 7);
    end = new Date(start); end.setDate(end.getDate() + 6);
  } else if (preset === "this_month") {
    start = new Date(now.getFullYear(), now.getMonth(), 1);
    end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  } else if (preset === "last_month") {
    start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    end = new Date(now.getFullYear(), now.getMonth(), 0);
  } else {
    return null;
  }
  const from = localDayStart(start.getFullYear(), start.getMonth(), start.getDate());
  const to = localDayEnd(end.getFullYear(), end.getMonth(), end.getDate());
  return {
    fromIso: from.toISOString(),
    toIso: to.toISOString(),
    label: `${from.toLocaleDateString(undefined, { month: "short", day: "numeric" })} to ${to.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`,
  };
}

// Custom range comes from <input type="date"> as plain YYYY-MM-DD strings with no timezone.
// Adding the time portion without a Z tells the browser to read it as local time, so the
// day boundaries line up with what the person actually picked rather than shifting with UTC.
function dateRangeForCustom(fromStr, toStr) {
  if (!fromStr || !toStr) return null;
  const from = new Date(`${fromStr}T00:00:00`);
  const to = new Date(`${toStr}T23:59:59.999`);
  return {
    fromIso: from.toISOString(),
    toIso: to.toISOString(),
    label: `${from.toLocaleDateString(undefined, { month: "short", day: "numeric" })} to ${to.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`,
  };
}

async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    return false;
  }
}

function Avatar({ member, size }) {
  const tint = MEMBER_TINTS[member.color_idx % MEMBER_TINTS.length];
  const parts = member.name.trim().split(/\s+/);
  const initials = parts.length > 1
    ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
    : member.name.trim().slice(0, 2).toUpperCase();
  return (
    <div className="cb-avatar" style={{ background: tint, width: size || 24, height: size || 24, fontSize: size ? size * 0.42 : 11 }}>
      {initials}
    </div>
  );
}

function StatusBadge({ status }) {
  if (status === "running") return <span className="cb-badge cb-badge-running">Running</span>;
  if (status === "paused") return <span className="cb-badge cb-badge-paused">Paused</span>;
  if (status === "submitted") return <span className="cb-badge cb-badge-submitted">Submitted</span>;
  return <span className="cb-badge cb-badge-todo">To do</span>;
}

function TableSkeleton({ rows = 4 }) {
  return (
    <div className="cb-skeleton-list">
      {Array.from({ length: rows }).map((_, i) => (
        <div className="cb-skeleton-row" key={i}>
          <div className="cb-skeleton-main">
            <div className="cb-skeleton-bar cb-skeleton-title" />
            <div className="cb-skeleton-bar cb-skeleton-meta" />
          </div>
          <div className="cb-skeleton-bar cb-skeleton-badge" />
          <div className="cb-skeleton-bar cb-skeleton-time" />
          <div className="cb-skeleton-bar cb-skeleton-action" />
        </div>
      ))}
    </div>
  );
}

function LoadingScreen({ collapsed = true }) {
  return (
    <div className="cb-loading-shell">
      <div className={`cb-loading-sidebar${collapsed ? " cb-loading-sidebar-collapsed" : ""}`}>
        <div className="cb-skeleton-bar cb-skeleton-logo" />
        <div className="cb-skeleton-bar cb-skeleton-navitem" />
        <div className="cb-skeleton-bar cb-skeleton-navitem" />
        <div className="cb-skeleton-bar cb-skeleton-navitem" />
      </div>
      <div className="cb-loading-main">
        <TableSkeleton rows={5} />
      </div>
    </div>
  );
}

function AuthBackdrop() {
  return (
    <>
      <div style={{
        position: "absolute",
        inset: 0,
        background: "radial-gradient(circle at 16% 18%, rgba(36, 92, 67, 0.045), transparent 34%), radial-gradient(circle at 86% 12%, rgba(36, 92, 67, 0.04), transparent 28%), linear-gradient(180deg, #f8fbf9 0%, #f4f8f5 100%)",
      }} />
      <div aria-hidden="true" style={{
        position: "absolute",
        left: -250,
        bottom: -285,
        width: 660,
        height: 660,
        borderRadius: "50%",
        border: "22px solid rgba(36, 92, 67, 0.038)",
        filter: "blur(1.5px)",
      }}>
        <div style={{
          position: "absolute", left: "50%", top: "50%", width: 8, height: 118,
          marginLeft: -4, marginTop: -112, borderRadius: 999,
          background: "rgba(36, 92, 67, 0.022)", transform: "rotate(-24deg)", transformOrigin: "50% 100%",
        }} />
        <div style={{
          position: "absolute", left: "50%", top: "50%", width: 8, height: 82,
          marginLeft: -4, marginTop: -78, borderRadius: 999,
          background: "rgba(36, 92, 67, 0.018)", transform: "rotate(54deg)", transformOrigin: "50% 100%",
        }} />
        <div style={{
          position: "absolute", left: "50%", top: "50%", width: 18, height: 18,
          marginLeft: -9, marginTop: -9, borderRadius: "50%",
          background: "rgba(36, 92, 67, 0.022)",
        }} />
      </div>
      <div aria-hidden="true" style={{
        position: "absolute",
        right: -225,
        top: -245,
        width: 560,
        height: 560,
        borderRadius: "50%",
        border: "18px solid rgba(36, 92, 67, 0.024)",
        filter: "blur(2px)",
      }}>
        <div style={{
          position: "absolute", left: "50%", top: "50%", width: 7, height: 92,
          marginLeft: -3.5, marginTop: -88, borderRadius: 999,
          background: "rgba(36, 92, 67, 0.016)", transform: "rotate(18deg)", transformOrigin: "50% 100%",
        }} />
        <div style={{
          position: "absolute", left: "50%", top: "50%", width: 7, height: 66,
          marginLeft: -3.5, marginTop: -62, borderRadius: 999,
          background: "rgba(36, 92, 67, 0.014)", transform: "rotate(104deg)", transformOrigin: "50% 100%",
        }} />
      </div>
      <div aria-hidden="true" style={{
        position: "absolute",
        left: "8%",
        top: "14%",
        width: 300,
        height: 300,
        borderRadius: "50%",
        background: "radial-gradient(circle, rgba(36, 92, 67, 0.026) 0%, rgba(36, 92, 67, 0.014) 42%, rgba(36, 92, 67, 0) 72%)",
        filter: "blur(18px)",
      }} />
      <div aria-hidden="true" style={{
        position: "absolute",
        right: "7%",
        bottom: "10%",
        width: 360,
        height: 360,
        borderRadius: "50%",
        background: "radial-gradient(circle, rgba(36, 92, 67, 0.024) 0%, rgba(36, 92, 67, 0.012) 44%, rgba(36, 92, 67, 0) 74%)",
        filter: "blur(22px)",
      }} />
    </>
  );
}

function AuthCard({ children, maxWidth = 620 }) {
  return (
    <div className="cb-center-screen" style={{ position: "relative", overflow: "hidden", background: "#f6faf7", alignItems: "center", justifyContent: "center", padding: "48px 24px" }}>
      <AuthBackdrop />
      <div style={{ position: "relative", zIndex: 1, width: "100%", maxWidth }}>
        {children}
      </div>
    </div>
  );
}

// Authentication is unresolved: never show the signed-in workspace shell yet.
function AuthLoadingScreen() {
  return (
    <AuthCard maxWidth={380}>
      <div className="cb-welcome" role="status" aria-live="polite" aria-busy="true">
        <div className="cb-welcome-mark"><Clock size={24} strokeWidth={2.2} /></div>
        <div className="cb-welcome-title">ClockBook</div>
        <div className="cb-welcome-sub">Checking your session…</div>
        <div className="cb-skeleton-bar" aria-hidden="true" style={{ width: "70%", height: 8, margin: "0 auto" }} />
      </div>
    </AuthCard>
  );
}

function AuthField({ label, type = "text", value, onChange, placeholder, autoFocus = false, required = false, icon = null, trailing = null, minLength, autoComplete }) {
  return (
    <div className="cb-field" style={{ textAlign: "left", marginBottom: 18 }}>
      <label className="cb-label" style={{ fontSize: 14, fontWeight: 700, color: "#334155", marginBottom: 8 }}>{label}</label>
      <div style={{
        display: "flex", alignItems: "center", gap: 12,
        border: "1px solid #d7dee6", borderRadius: 12, background: "#fff",
        minHeight: 58, padding: "0 16px", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.3)",
      }}>
        {icon && <div style={{ color: "#64748b", display: "flex", alignItems: "center", justifyContent: "center", flex: "0 0 auto" }}>{icon}</div>}
        <input
          className="cb-input"
          type={type}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          autoFocus={autoFocus}
          required={required}
          minLength={minLength}
          autoComplete={autoComplete}
          style={{
            border: "none", outline: "none", boxShadow: "none",
            minHeight: 56, padding: 0, background: "transparent",
            flex: 1, color: "#0f172a", fontSize: 16,
          }}
        />
        {trailing && <div style={{ display: "flex", alignItems: "center", justifyContent: "center", flex: "0 0 auto" }}>{trailing}</div>}
      </div>
    </div>
  );
}

function LoginScreen({ onLogin, now }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [activeInstanceConflict, setActiveInstanceConflict] = useState(false);

  async function submit(e, takeover = false) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await onLogin(email, password, takeover);
    } catch (err) {
      const conflict = err?.status === 409 && String(err?.message || "").includes("already active");
      setActiveInstanceConflict(conflict);
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <AuthCard maxWidth={650}>
      <div className="cb-welcome" style={{
        maxWidth: 650,
        margin: "0 auto",
        background: "rgba(255,255,255,0.96)",
        border: "1px solid rgba(206, 216, 224, 0.92)",
        borderRadius: 22,
        boxShadow: "0 24px 50px rgba(15, 23, 42, 0.08)",
        padding: "36px 48px 28px",
        textAlign: "center",
        backdropFilter: "blur(10px)",
      }}>
        <div className="cb-welcome-mark cb-season-brand-mark" style={{
          width: 84,
          height: 84,
          margin: "0 auto 20px",
          borderRadius: 20,
          background: "linear-gradient(145deg, #2b6b4d 0%, #245c43 100%)",
          color: "#fff",
          display: "flex", alignItems: "center", justifyContent: "center",
          boxShadow: "0 14px 28px rgba(36, 92, 67, 0.18)",
        }}><Clock size={40} strokeWidth={2.2} /><SeasonalLogoHat now={now}/></div>
        <div className="cb-welcome-title" style={{ fontSize: 28, fontWeight: 800, letterSpacing: "-0.03em", color: "#0f172a", marginBottom: 6 }}>ClockBook</div>
        <div style={{ fontSize: 15, fontWeight: 650, color: "#587064", letterSpacing: "0.01em", marginBottom: 24 }}>Track work. Stay accurate.</div>
        <div style={{ fontSize: 56, lineHeight: 1.02, fontWeight: 800, letterSpacing: "-0.05em", color: "#071321", marginBottom: 12 }}>Welcome back</div>
        <div className="cb-welcome-sub" style={{ fontSize: 18, color: "#64748b", maxWidth: 420, margin: "0 auto 34px", lineHeight: 1.45 }}>Sign in to continue to your workspace.</div>
        <form onSubmit={submit} style={{ maxWidth: 530, margin: "0 auto" }}>
          <AuthField
            label="Email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Enter your email"
            autoFocus
            required
            autoComplete="email"
            icon={<Mail size={22} strokeWidth={2} />}
          />
          <AuthField
            label="Password"
            type={showPassword ? "text" : "password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your password"
            required
            autoComplete="current-password"
            icon={<Lock size={22} strokeWidth={2} />}
            trailing={<button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? "Hide password" : "Show password"} style={{ background: "transparent", border: "none", padding: 0, display: "flex", alignItems: "center", color: "#64748b", cursor: "pointer" }}>{showPassword ? <EyeOff size={22} strokeWidth={2} /> : <Eye size={22} strokeWidth={2} />}</button>}
          />
          {error && <div className="cb-error" style={{ marginBottom: 16, textAlign: "left" }}>{error}</div>}
          <button type="submit" className="cb-btn cb-btn-primary" style={{ width: "100%", justifyContent: "center", minHeight: 58, borderRadius: 12, fontSize: 17, fontWeight: 800, background: "linear-gradient(135deg, #2b6b4d 0%, #245c43 100%)", boxShadow: "0 12px 22px rgba(36, 92, 67, 0.18)", borderColor: "#245c43", marginTop: 12 }} disabled={busy}>
            {busy ? "Signing in..." : "Sign in"}
          </button>
          {activeInstanceConflict && (
            <button
              type="button"
              className="cb-btn"
              style={{ width: "100%", justifyContent: "center", minHeight: 46, marginTop: 10 }}
              disabled={busy}
              onClick={(e) => submit(e, true)}
            >
              Use ClockBook here instead
            </button>
          )}
        </form>
        <div style={{ display: "flex", alignItems: "center", gap: 12, margin: "26px auto 16px", maxWidth: 530 }}>
          <div style={{ height: 1, flex: 1, background: "#e7edf2" }} />
        </div>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 10, color: "#64748b", fontSize: 16, fontWeight: 500 }}>
          <ShieldCheck size={19} strokeWidth={2.1} />
          <span>Secure workspace access</span>
        </div>
      </div>
    </AuthCard>
  );
}

function InvitationAcceptScreen({ token, onAccepted }) {
  const [invite, setInvite] = useState(null);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    api.getInvitation(token)
      .then((data) => {
        if (!alive) return;
        setInvite(data);
        setName(data.name || "");
      })
      .catch((err) => { if (alive) setError(err.message || "This invitation is not available"); });
    return () => { alive = false; };
  }, [token]);

  async function submit(e) {
    e.preventDefault();
    if (!invite || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api.acceptInvitation(token, password, name.trim());
      await onAccepted(result);
    } catch (err) {
      setError(err.message || "Could not accept invitation");
      setBusy(false);
    }
  }

  return (
    <div className="cb-center-screen">
      <div className="cb-welcome" style={{ maxWidth: 430 }}>
        <div className="cb-welcome-mark"><Building2 size={22} /></div>
        <div className="cb-welcome-title cb-serif">Join a ClockBook workspace</div>
        {!invite && !error && <div className="cb-welcome-sub">Checking your invitation...</div>}
        {invite && (
          <>
            <div className="cb-welcome-sub">
              You have been invited to <strong>{invite.workspace_name}</strong> as {roleLabel(invite.role)}.
            </div>
            <form onSubmit={submit}>
              <div className="cb-field" style={{ textAlign: "left" }}>
                <label className="cb-label">Email</label>
                <input spellCheck={false} lang="en" className="cb-input" value={invite.email} disabled />
              </div>
              {!invite.existing_user && (
                <div className="cb-field" style={{ textAlign: "left" }}>
                  <label className="cb-label">Your name</label>
                  <input spellCheck={false} lang="en" className="cb-input" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
                </div>
              )}
              <div className="cb-field" style={{ textAlign: "left" }}>
                <label className="cb-label">{invite.existing_user ? "Your existing ClockBook password" : "Choose a password"}</label>
                <input className="cb-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required autoFocus={invite.existing_user} />
              </div>
              {invite.existing_user && <div className="cb-hint" style={{ marginBottom: 12 }}>This uses your existing ClockBook login. Your password is not changed.</div>}
              {error && <div className="cb-error" style={{ marginBottom: 14 }}>{error}</div>}
              <button type="submit" className="cb-btn cb-btn-primary" style={{ width: "100%", justifyContent: "center" }} disabled={busy}>
                {busy ? "Joining..." : `Join ${invite.workspace_name}`}
              </button>
            </form>
          </>
        )}
        {!invite && error && <div className="cb-error">{error}</div>}
      </div>
    </div>
  );
}

function ClaimScreen({ unclaimed, onClaim }) {
  const [mode, setMode] = useState(unclaimed.length ? "existing" : "new");
  const [memberId, setMemberId] = useState(unclaimed[0] ? unclaimed[0].id : "");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await onClaim({
        memberId: mode === "existing" ? memberId : null,
        name: mode === "new" ? name : null,
        email, password,
      });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="cb-center-screen">
      <div className="cb-welcome" style={{ maxWidth: 420 }}>
        <div className="cb-welcome-mark"><Clock size={22} /></div>
        <div className="cb-welcome-title cb-serif">Set up your login</div>
        <div className="cb-welcome-sub">
          This workspace has data already but no passwords yet. The first person to set one up becomes the admin.
        </div>
        <form onSubmit={submit}>
          {unclaimed.length > 0 && (
            <div className="cb-tabs" style={{ marginBottom: 14, width: "fit-content", marginLeft: "auto", marginRight: "auto" }}>
              <button type="button" className={`cb-tab ${mode === "existing" ? "active" : ""}`} onClick={() => setMode("existing")}>I am already listed</button>
              <button type="button" className={`cb-tab ${mode === "new" ? "active" : ""}`} onClick={() => setMode("new")}>I am new</button>
            </div>
          )}
          {mode === "existing" ? (
            <div className="cb-field" style={{ textAlign: "left" }}>
              <label className="cb-label">Which one are you?</label>
              <select className="cb-select" value={memberId} onChange={(e) => setMemberId(e.target.value)}>
                {unclaimed.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </div>
          ) : (
            <div className="cb-field" style={{ textAlign: "left" }}>
              <label className="cb-label">Your name</label>
              <input spellCheck={false} lang="en" className="cb-input" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
          )}
          <div className="cb-field" style={{ textAlign: "left" }}>
            <label className="cb-label">Email</label>
            <input className="cb-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <div className="cb-field" style={{ textAlign: "left" }}>
            <label className="cb-label">Choose a password</label>
            <input className="cb-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required />
          </div>
          {error && <div className="cb-error" style={{ marginBottom: 14 }}>{error}</div>}
          <button type="submit" className="cb-btn cb-btn-primary" style={{ width: "100%", justifyContent: "center" }} disabled={busy}>
            Set up and continue
          </button>
        </form>
      </div>
    </div>
  );
}

const ACCESS_PERMISSION = {
  SEASONAL: "manage_seasonal_celebrations",
  BIRTHDAY_WISHES: "manage_birthday_wishes",
  PERSPECTIVES: "manage_daily_perspectives",
  INSIGHTS_LEAVE_CAPACITY: "insights_leave_capacity",
  REPORT_HELP: "report_help",
  REPORT_CLIENT_WORKLOAD: "report_client_workload",
  REPORT_OVERRIDES: "report_manual_overrides",
  REPORT_AUDIT: "report_audit",
  MANAGE_PODS: "manage_pods",
  ASSIGN_PODS_ACROSS_PODS: "assign_pods_across_pods",
  CHANGE_OWN_POD: "change_own_pod",
  ADD_STAFF_MANUALLY: "add_staff_manually",
  MANAGE_LEARNING_CATEGORIES: "manage_learning_categories",
  MANAGE_DELEGATION_EXCLUSIONS: "manage_delegation_exclusions",
  MANAGE_WORKSPACE_BRANDING: "manage_workspace_branding",
  MANAGE_INTEGRATIONS: "manage_integrations",
  MANAGE_MCP_ACCESS: "manage_mcp_access",
  MANAGE_RECOVERY_NOTIFICATIONS: "manage_recovery_notifications",
  MANAGE_KARBON_PLANNER: "manage_karbon_planner",
  MANAGE_AUDIT_RECORDING: "manage_audit_recording",
  MANAGE_SUPER_ADMINS: "manage_super_admins",
  VIEW_TRACKED_TIME: "view_tracked_time",
  ACTIVITY_TRENDS: "view_activity_time_trends",
  MANAGE_UTILISATION: "manage_utilisation_targets",
  MANAGE_WORK_SCHEDULES: "manage_work_schedules",
  TIME_INTEGRITY_AUDIT: "view_time_integrity_audit",
  CONNECTION_DIAGNOSTICS: "view_connection_diagnostics",
};

function hasAdditionalPermission(member, permission) {
  if (!member) return false;
  if (member.role === "super_admin") return true;
  if (permission === ACCESS_PERMISSION.INSIGHTS_LEAVE_CAPACITY && member.can_view_leave_capacity_insights) return true;
  return Array.isArray(member.additional_permissions) && member.additional_permissions.includes(permission);
}

function reportModesForMember(member) {
  if (!member) return [];
  if (member.role === "super_admin") return ["help", "overrides", "inactivity", "integrity", "workload", "diagnostics", "activity-trends"];
  if (member.role !== "admin") return [];
  const modes = [];
  if (hasAdditionalPermission(member, ACCESS_PERMISSION.REPORT_HELP)) modes.push("help");
  if (hasAdditionalPermission(member, ACCESS_PERMISSION.REPORT_CLIENT_WORKLOAD)) modes.push("workload");
  if (hasAdditionalPermission(member, ACCESS_PERMISSION.REPORT_OVERRIDES)) modes.push("overrides");
  if (hasAdditionalPermission(member, ACCESS_PERMISSION.REPORT_AUDIT)) modes.push("inactivity");
  if (hasAdditionalPermission(member, ACCESS_PERMISSION.TIME_INTEGRITY_AUDIT)) modes.push("integrity");
  if (hasAdditionalPermission(member, ACCESS_PERMISSION.CONNECTION_DIAGNOSTICS)) modes.push("diagnostics");
  if (hasAdditionalPermission(member, ACCESS_PERMISSION.ACTIVITY_TRENDS)) modes.push("activity-trends");
  return modes;
}

function Sidebar({ now, timezoneName, view, setView, isAdmin, isSuperAdmin, canViewReports = false, canManageWorkSchedules = false, alwaysShowSettings = false, karbonConnected = false, pageScope = "" }) {
  const [collapsed, setCollapsed] = useState(() => readNavigation(pageScope).sidebarCollapsed);
  const [tooltip, setTooltip] = useState(null);
  function toggleSidebar() {
    const next = !collapsed;
    setTooltip(null);
    setCollapsed(next);
    saveNavigation(pageScope, {sidebarCollapsed: next});
  }
  function showNavLabel(event, label) {
    if (!collapsed) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const mobile = window.innerWidth <= 760;
    setTooltip({
      label,
      left: mobile ? Math.max(8, Math.min(rect.left, window.innerWidth - 228)) : rect.right + 8,
      top: mobile ? rect.bottom + 8 : Math.max(18, Math.min(rect.top + rect.height / 2, window.innerHeight - 18)),
      mobile,
    });
  }
  useEffect(() => {
    if (!tooltip) return;
    const hide = () => setTooltip(null);
    window.addEventListener("resize", hide);
    window.addEventListener("scroll", hide, true);
    return () => {
      window.removeEventListener("resize", hide);
      window.removeEventListener("scroll", hide, true);
    };
  }, [tooltip]);
  const items = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "workweek", label: "Planner", icon: CalendarIcon },
    ...(isAdmin ? [{ id: "planner", label: "Automations", icon: Workflow }] : []),
    { id: "templates", label: "Templates", icon: ListTree },
    { id: "clients", label: "Clients", icon: Building2 },
    { id: "calendar", label: "Calendar", icon: CalendarDays },
    ...(canManageWorkSchedules ? [{ id: "work-schedules", label: "Work schedules", icon: AlarmClock }] : []),
    { id: "insights", label: "Insights", icon: BarChart3 },
    { id: "export", label: "Export", icon: FileSpreadsheet },
    ...(karbonConnected ? [{ id: "reconcile", label: "Karbon Check", icon: CheckCircle2 }] : []),
    { id: "learning", label: "Learning & Development", icon: GraduationCap },
    { id: "staff", label: "Staff", icon: Users },
    ...(canViewReports ? [{ id: "reports", label: "Reports", icon: HeartHandshake }] : []),
    ...((isAdmin || alwaysShowSettings) ? [{ id: "settings", label: "Settings", icon: Settings }] : []),
  ];
  return (
    <aside className={`cb-sidebar${collapsed ? " cb-sidebar-collapsed" : ""}`} aria-label="ClockBook sidebar">
      <div className="cb-brand">
        <div className="cb-brand-mark cb-season-brand-mark" aria-hidden="true"><Clock size={15} /><SeasonalLogoHat now={now} timezoneName={timezoneName}/></div>
        {!collapsed && <div className="cb-brand-name cb-serif">Clockbook</div>}
      </div>
      <nav className="cb-nav" id="cb-primary-navigation" aria-label="Main navigation" onScroll={() => setTooltip(null)}>
        {items.map((it) => (
          <button type="button" key={it.id} data-tour-nav={it.id}
            className={`cb-nav-item ${view === it.id ? "active" : ""}`}
            aria-label={it.label} aria-current={view === it.id ? "page" : undefined}
            onMouseEnter={e => showNavLabel(e, it.label)} onMouseLeave={() => setTooltip(null)}
            onFocus={e => showNavLabel(e, it.label)} onBlur={() => setTooltip(null)}
            onKeyDown={e => { if (e.key === "Escape") setTooltip(null); }}
            onClick={() => { setTooltip(null); setView(it.id); }}>
            <it.icon size={16} aria-hidden="true"/>
            {!collapsed && <span className="cb-nav-label">{it.label}</span>}
          </button>
        ))}
      </nav>
      <div className="cb-sidebar-footer">
        {!collapsed && <div className="cb-sidebar-foot">Time tracked here stays in your firm's own database until you export it.</div>}
        <button type="button" className="cb-sidebar-toggle" onClick={toggleSidebar}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!collapsed} aria-controls="cb-primary-navigation">
          {collapsed ? <PanelLeftOpen size={17}/> : <PanelLeftClose size={17}/>}
          {!collapsed && <span className="cb-sidebar-toggle-label">Collapse sidebar</span>}
        </button>
      </div>
      {collapsed && tooltip && createPortal(
        <div className={`cb-sidebar-tooltip${tooltip.mobile ? " mobile" : ""}`} style={{left:tooltip.left,top:tooltip.top}} aria-hidden="true">{tooltip.label}</div>,
        document.body
      )}
    </aside>
  );
}

function WorkspaceLogo({ workspace, size = 22 }) {
  const logo = workspace?.logo_data_url || "";
  return logo ? (
    <img src={logo} alt="" style={{ width: size, height: size, objectFit: "contain", borderRadius: 5, flexShrink: 0 }} />
  ) : (
    <span style={{ width: size, height: size, display: "inline-flex", alignItems: "center", justifyContent: "center", borderRadius: 5, background: "var(--paper-soft)", flexShrink: 0 }}>
      <Building2 size={Math.max(12, size - 8)} />
    </span>
  );
}

function TopBar({ currentUser, onLogout, pinnedTask, now, onPause, onResume, onComplete, onQuickMeeting, onStartTour, workspaces = [], activeWorkspaceId = "", onSwitchWorkspace, realIsSuperAdmin = false, demoViewMode = "super_admin", showDemoModeControls = true, onToggleDemoModeControls, timerActionPending = null, quickSwitchSetup = null }) {
  const isAdmin = isAdminRole(currentUser.role);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const workspaceMenuRef = useRef(null);
  const activeWorkspace = workspaces.find((workspace) => workspace.id === activeWorkspaceId) || workspaces[0] || null;
  useEffect(() => {
    if (!workspaceMenuOpen) return;
    const close = (event) => { if (workspaceMenuRef.current && !workspaceMenuRef.current.contains(event.target)) setWorkspaceMenuOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [workspaceMenuOpen]);
  const isPaused = pinnedTask && pinnedTask.status === "paused";
  const elapsed = pinnedTask ? elapsedSeconds(pinnedTask, now) : 0;
  return (
    <div className="cb-topbar" style={{ gap: 16, minHeight: 70, paddingTop: 10, paddingBottom: 10 }}>
      {pinnedTask ? (
        <div className={`cb-tracking${isPaused ? " paused" : ""}`} style={{ minHeight: 48, padding: "7px 10px", borderRadius: 10, flex: "1 1 360px", maxWidth: 760 }}>
          <div className="cb-tracking-dot" />
          <div className="cb-tracking-text" style={{ minWidth: 0, flex: 1 }}>
            <div className="cb-tracking-label" style={{ marginBottom: 2, fontSize: 11.5 }}>{isPaused ? "Paused" : "Now tracking"}</div>
            <div className="cb-tracking-name" style={{ lineHeight: 1.25, overflow: "hidden", textOverflow: "ellipsis" }}>{taskClientLabel(pinnedTask)}: {taskDisplayHeading(pinnedTask)}</div>
          </div>
          <div className="cb-tracking-time cb-mono" style={{ fontSize: 14, fontWeight: 750, padding: "0 4px" }}>{formatHMS(elapsed)}</div>
          <div className="cb-tracking-actions" style={{ gap: 6 }}>
            {isPaused ? (
              <button className="cb-btn cb-btn-sm" onClick={onResume} disabled={timerActionPending?.taskId === pinnedTask.id} style={{ minWidth: 94, justifyContent: "center" }}>
                <Play size={13} />{timerActionPending?.taskId === pinnedTask.id && timerActionPending?.action === "start" ? "Resuming…" : "Resume"}
              </button>
            ) : (
              <button className="cb-btn cb-btn-sm" onClick={onPause} disabled={timerActionPending?.taskId === pinnedTask.id} style={{ minWidth: 94, justifyContent: "center" }}>
                <Pause size={13} />{timerActionPending?.taskId === pinnedTask.id && timerActionPending?.action === "pause" ? "Pausing…" : "Pause"}
              </button>
            )}
            <button className="cb-btn cb-btn-sm cb-btn-primary cb-btn-complete" onClick={onComplete} disabled={timerActionPending?.taskId === pinnedTask.id}><CheckCircle2 size={13} />Complete</button>
          </div>
        </div>
      ) : (
        <div style={{ color: "var(--ink-faint)", fontSize: 13 }}>No timer running</div>
      )}
      <div className="cb-user-menu" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
        {activeWorkspace && (
          <div ref={workspaceMenuRef} style={{ position: "relative" }}>
            <button
              type="button"
              className="cb-btn cb-btn-sm"
              title={workspaces.length > 1 ? "Switch workspace" : "Current workspace"}
              onClick={() => workspaces.length > 1 && setWorkspaceMenuOpen((open) => !open)}
              style={{ minHeight: 34, minWidth: workspaces.length > 1 ? 170 : undefined, justifyContent: "flex-start", gap: 8, paddingRight: 9 }}
            >
              <WorkspaceLogo workspace={activeWorkspace} size={20} />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 145 }}>{activeWorkspace.name}</span>
              {workspaces.length > 1 && <ChevronDown size={13} style={{ marginLeft: "auto" }} />}
            </button>
            {workspaceMenuOpen && workspaces.length > 1 && (
              <div style={{ position: "absolute", top: "calc(100% + 6px)", left: 0, zIndex: 80, minWidth: 240, padding: 6, background: "var(--paper)", border: "1px solid var(--border)", borderRadius: 9, boxShadow: "0 10px 28px rgba(18, 28, 45, .14)" }}>
                {workspaces.map((workspace) => (
                  <button
                    key={workspace.id}
                    type="button"
                    onClick={() => { setWorkspaceMenuOpen(false); onSwitchWorkspace && onSwitchWorkspace(workspace.id); }}
                    style={{ width: "100%", display: "flex", alignItems: "center", gap: 9, padding: "8px 9px", border: 0, borderRadius: 7, background: workspace.id === activeWorkspace.id ? "var(--paper-soft)" : "transparent", color: "var(--ink)", cursor: "pointer", textAlign: "left", font: "inherit" }}
                  >
                    <WorkspaceLogo workspace={workspace} size={24} />
                    <span style={{ minWidth: 0 }}><span style={{ display: "block", fontWeight: 650, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{workspace.name}</span><span className="cb-hint">{realIsSuperAdmin && workspace.role === "super_admin" && demoViewMode !== "super_admin" ? (demoViewMode === "member" ? "Staff" : "Admin") : roleLabel(workspace.role)}</span></span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {quickSwitchSetup}
        <button className="cb-btn cb-btn-sm" data-tour="global-meeting" onClick={onQuickMeeting} title="Create a Google Meet now (Ctrl+Shift+M)">
          <Video size={13} />Meeting
        </button>
        {onStartTour && (
          <button className="cb-btn cb-btn-sm" onClick={onStartTour} title="Replay the ClockBook guided tour">
            <HelpCircle size={13} />Tour
          </button>
        )}
        {realIsSuperAdmin ? (
          <button
            type="button"
            className="cb-user-btn"
            onClick={onToggleDemoModeControls}
            aria-pressed={showDemoModeControls}
            title={showDemoModeControls ? "Hide Demo/View Mode controls in Settings" : "Show Demo/View Mode controls in Settings"}
            style={{ font: "inherit" }}
          >
            <Avatar member={currentUser} />
            {currentUser.name}
            {isAdmin && <span className="cb-role-badge">{currentUser.role === "super_admin" ? "Super Admin" : "Admin"}</span>}
          </button>
        ) : (
          <div className="cb-user-btn" style={{ cursor: "default" }}>
            <Avatar member={currentUser} />
            {currentUser.name}
            {isAdmin && <span className="cb-role-badge">{currentUser.role === "super_admin" ? "Super Admin" : "Admin"}</span>}
          </div>
        )}
        <button className="cb-btn cb-btn-sm cb-btn-ghost" onClick={onLogout} title="Log out">
          <LogOut size={13} />Log out
        </button>
      </div>
    </div>
  );
}

function TaskRow({ task, now, currentUser, members, onStart, onPause, onComplete, onDelete, onReassign, onReset, onChangeClient, hideClient, hideTemplatePrefix = false, automationTask = false, timerActionPending = null }) {
  const isMine = task.owner_id === currentUser.id;
  const isAdmin = isAdminRole(currentUser.role);
  const handedOver = task.handed_over === true;
  // The authenticated Super Admin can simulate a restricted role. Apply that view's
  // visibility to the counterpart as well, without revealing hidden names in the UI.
  const handoverName = (id, name) => {
    if (!id || id === currentUser.id || currentUser.role === "super_admin") return name;
    const person = members.find(m => m.id === id);
    if (!person || (person.role === "super_admin" && !(isAdmin && hasAdditionalPermission(currentUser, ACCESS_PERMISSION.MANAGE_SUPER_ADMINS))) || (isAdmin && currentUser.pod_id && person.pod_id !== currentUser.pod_id)) return "Another colleague";
    return name;
  };
  const canReset = isMine || isAdmin;
  const elapsed = elapsedSeconds(task, now);
  const owner = members.find((m) => m.id === task.owner_id);
  // A task created from logging help given or received can still be deleted by whoever
  // logged it for a short window afterward, matching the backend's own 30-minute allowance,
  // identified by the fixed task_type this specific flow always sets
  const isHelpEntry = task.task_type === "Non-billable: Colleague Support";
  const withinHelpGraceWindow = isHelpEntry && task.submitted_at && (now - new Date(task.submitted_at).getTime()) <= 30 * 60 * 1000;
  return (
    <div className={`cb-row cb-task-row${task.status === "running" ? " cb-task-row-running" : ""}`} data-task-id={task.id} tabIndex={-1}>
      <div className="cb-row-main">
        {!hideClient && <div className="cb-row-client"><Building2 size={11} />{taskClientLabel(task)}</div>}
        <div className="cb-row-task" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span title={taskDisplayHeading(task)}>{hideTemplatePrefix ? taskHeading(task.name, task.bank_account_name, task.pay_period_type, task.pay_period_number) : taskDisplayHeading(task)}</span>
          {taskPeriodContext(task) && (
            <span
              title="Work period"
              style={{
                display: "inline-flex", alignItems: "center", padding: "2px 7px", borderRadius: 999,
                border: "1px solid var(--line)", color: "var(--ink-soft)", fontSize: 11, fontWeight: 600,
                lineHeight: 1.4, whiteSpace: "nowrap",
              }}
            >
              {taskPeriodContext(task)}
            </span>
          )}
        </div>
        <div className="cb-row-meta" style={{ marginTop: 4, lineHeight: 1.5, color: "var(--ink-soft)" }}>
          {task.role && <span>{task.role}</span>}
          {task.task_type && <span>{task.task_type}</span>}
          {task.source_template_name && <span>Template: {task.source_template_name}</span>}
          <span>
            Owner:{" "}
            {isAdmin ? (
              <select
                className="cb-owner-select"
                value={task.owner_id || ""}
                onChange={(e) => onReassign(task.id, e.target.value)}
                disabled={handedOver || (task.status !== "todo" && task.status !== "paused")}
              >
                {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            ) : (
              owner ? owner.name : "unassigned"
            )}
          </span>
          {task.assigned_to_name && <span style={{ fontWeight: 600 }} title="Original recorded time remains with the owner">Assigned to: {handoverName(task.assigned_to_id, task.assigned_to_name)}</span>}
          {task.reassigned_from_name && <span style={{ fontWeight: 600 }} title="Reassignment history">Reassigned from: {handoverName(task.reassigned_from_id, task.reassigned_from_name)}</span>}
        </div>
      </div>
      <StatusBadge status={task.status} />
      <div className="cb-row-time cb-mono">{elapsed > 0 ? formatHM(elapsed) : "0m"}</div>
      <div className="cb-row-actions">
        {(task.status === "todo" || task.status === "paused") && (
          <button
            className="cb-icon-btn cb-task-action-timer"
            title={timerActionPending ? (timerActionPending.taskId === task.id && timerActionPending.action === "start" ? "Starting…" : "Timer update in progress…") : (isMine ? "Start" : `Owned by ${owner ? owner.name : "someone else"}`)}
            disabled={!isMine || Boolean(timerActionPending)}
            onClick={() => onStart(task)}
          >
            <Play size={14} />
          </button>
        )}
        {task.status === "running" && (
          <button
            className="cb-icon-btn cb-task-action-timer"
            title={timerActionPending ? (timerActionPending.taskId === task.id && timerActionPending.action === "pause" ? "Pausing…" : "Timer update in progress…") : "Pause"}
            disabled={!isMine || Boolean(timerActionPending)}
            onClick={() => onPause(task.id)}
          >
            <Pause size={14} />
          </button>
        )}
        {(task.status === "running" || task.status === "paused") && canReset && (
          <button
            className="cb-icon-btn cb-task-action-reset"
            title="Reset time"
            onClick={() => {
              if (window.confirm(`Reset "${task.client_name}: ${task.name}"? This clears ${formatHM(elapsed)} of tracked time back to zero and moves it back to To do.`)) {
                onReset(task.id);
              }
            }}
          >
            <RotateCcw size={14} />
          </button>
        )}
        {(task.status === "running" || task.status === "paused") && (
          <button className="cb-btn cb-btn-sm cb-btn-primary cb-btn-complete cb-task-action-complete" disabled={!isMine} onClick={() => onComplete(task)}>
            Complete
          </button>
        )}
        {isMine && task.can_change_client === true && ["todo", "paused", "running"].includes(task.status) && onChangeClient && (
          <button className="cb-icon-btn cb-task-action-edit" title="Edit task" aria-label="Edit task" onClick={() => onChangeClient(task)}>
            <Edit3 size={14} />
          </button>
        )}
        {(!automationTask || (isAdmin && task.status === "todo" && !task.segments?.length && !task.adjusted_seconds && !task.submitted_at && !task.pushed_to_karbon)) && (isAdmin || (isMine && (task.status !== "submitted" || withinHelpGraceWindow))) && (
          <button
            className="cb-icon-btn cb-btn-danger cb-task-action-delete"
            title="Delete"
            onClick={() => {
              if (task.status === "todo" || window.confirm(`This task has ${formatHM(elapsed)} tracked on it. Delete it anyway?`)) {
                onDelete(task.id);
              }
            }}
          >
            <Trash2 size={14} />
          </button>
        )}
      </div>
    </div>
  );
}

// If the person picked a specific account for a bank-required template task, use that,
// otherwise auto-fill it when the client only has one account to begin with, this is used
// consistently for what is shown, what counts as complete, and what actually gets submitted,
// so those three things can never disagree with each other.
function resolvedBankAccountId(row, taskId, clientAccounts) {
  if (row.bankAccountByTaskId[taskId]) return row.bankAccountByTaskId[taskId];
  if (clientAccounts.length === 1) return clientAccounts[0].id;
  return "";
}

const BUILTIN_HELPING_TASK_TYPE = "Helping/Training";
const BUILTIN_LEARNING_TASK_TYPE = "Learning & Development";
const MIN_LEARNING_NOTE_WORDS = 5;
const MAX_LEARNING_NOTE_WORDS = 40;

function SuggestedTasksReviewModal({ suggestions, clients, templates, roles, taskTypes, bankAccounts, members, currentUser, onClose, onDone, onCreateTasks }) {
  const [rows, setRows] = useState(() =>
    suggestions.map((s) => ({
      suggestion: s,
      clientId: "",
      role: "",
      useTemplate: null, // null until chosen, then true or false
      templateId: "",
      selectedTaskIds: [], // which specific tasks within the chosen template, none pre-checked
      taskType: "",
      helpedMemberId: "",
      helpedMemberByTaskId: {},
      bankAccountByTaskId: {},
    }))
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function updateRow(index, patch) {
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }

  function templateTasksFor(row) {
    if (!row.useTemplate || !row.templateId) return [];
    const tpl = templates.find((t) => t.id === row.templateId);
    return tpl ? tpl.tasks : [];
  }

  function selectedTemplateTasksFor(row) {
    return templateTasksFor(row).filter((t) => row.selectedTaskIds.includes(t.id));
  }

  function bankTasksFor(row) {
    return selectedTemplateTasksFor(row).filter((t) => t.requires_bank_account);
  }

  function toggleTemplateTaskId(index, taskId) {
    setRows((prev) => prev.map((r, i) => {
      if (i !== index) return r;
      const isSelected = r.selectedTaskIds.includes(taskId);
      const nextBankAccountByTaskId = { ...r.bankAccountByTaskId };
      const nextHelpedMemberByTaskId = { ...r.helpedMemberByTaskId };
      if (isSelected) { delete nextBankAccountByTaskId[taskId]; delete nextHelpedMemberByTaskId[taskId]; }
      return {
        ...r,
        selectedTaskIds: isSelected ? r.selectedTaskIds.filter((id) => id !== taskId) : [...r.selectedTaskIds, taskId],
        bankAccountByTaskId: nextBankAccountByTaskId,
        helpedMemberByTaskId: nextHelpedMemberByTaskId,
      };
    }));
  }

  function isRowComplete(row) {
    if (!row.clientId || !row.role || row.useTemplate === null) return false;
    if (row.useTemplate === false) {
      if (!row.taskType) return false;
      if (row.taskType === BUILTIN_HELPING_TASK_TYPE && !row.helpedMemberId) return false;
      return true;
    }
    if (!row.templateId || row.selectedTaskIds.length === 0) return false;
    const clientAccounts = bankAccounts.filter((a) => a.client_id === row.clientId);
    return selectedTemplateTasksFor(row).every((t) => {
      if (t.requires_bank_account && !resolvedBankAccountId(row, t.id, clientAccounts)) return false;
      if (t.task_type === BUILTIN_HELPING_TASK_TYPE && !row.helpedMemberByTaskId[t.id]) return false;
      return true;
    });
  }

  const allComplete = rows.length > 0 && rows.every(isRowComplete);

  async function handleCreate() {
    setError("");
    if (!allComplete) {
      setError("Finish classifying every item before creating tasks, each one needs at least a client, a role, a template choice, and at least one task selected from it.");
      return;
    }
    setBusy(true);
    try {
      const payloads = [];
      for (const row of rows) {
        const client = clients.find((c) => c.id === row.clientId);
        if (row.useTemplate === false) {
          payloads.push({
            client_id: row.clientId, client_name: client.name, name: row.suggestion.summary,
            role: row.role, task_type: row.taskType,
            helped_member_id: row.taskType === BUILTIN_HELPING_TASK_TYPE ? row.helpedMemberId : null,
            source_calendar_event_id: row.suggestion.id,
          });
        } else {
          const clientAccounts = bankAccounts.filter((a) => a.client_id === row.clientId);
          const tpl = templates.find((t) => t.id === row.templateId);
          for (const tt of selectedTemplateTasksFor(row)) {
            const accountId = tt.requires_bank_account ? resolvedBankAccountId(row, tt.id, clientAccounts) : null;
            const account = accountId ? bankAccounts.find((a) => a.id === accountId) : null;
            payloads.push({
              client_id: row.clientId, client_name: client.name, name: tt.name,
              role: row.role, task_type: tt.task_type,
              helped_member_id: tt.task_type === BUILTIN_HELPING_TASK_TYPE ? (row.helpedMemberByTaskId[tt.id] || null) : null,
              bank_account_id: account ? account.id : null,
              bank_account_name: account ? account.name : "",
              tracks_number_label: tt.tracks_number_label || "",
              source_calendar_event_id: row.suggestion.id,
              source_template_name: tpl ? tpl.name : null,
              source_template_field: tpl ? tpl.field : null,
              source_template_category: tpl ? (tpl.category || null) : null,
            });
          }
        }
      }
      await onCreateTasks(payloads);
      await onDone();
    } catch (err) {
      setError(err.message || "Could not create tasks");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cb-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cb-modal" style={{ maxWidth: 720 }}>
        <div className="cb-modal-head">
          <div className="cb-modal-title">Add to To Do</div>
          <button className="cb-icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="cb-modal-body">
          {rows.map((row, i) => {
            const bankTasks = bankTasksFor(row);
            const templateTasks = templateTasksFor(row);
            const clientAccounts = row.clientId ? bankAccounts.filter((a) => a.client_id === row.clientId) : [];
            return (
              <div key={row.suggestion.id} style={{ padding: "14px 0", borderBottom: i < rows.length - 1 ? "1px solid var(--line)" : "none" }}>
                <div style={{ fontWeight: 500, marginBottom: 10 }}>{row.suggestion.summary}</div>
                <div className="cb-field-row">
                  <div className="cb-field">
                    <label className="cb-label">Client</label>
                    <SearchableSelect
                      options={clients} value={row.clientId} onChange={(v) => updateRow(i, { clientId: v })}
                      placeholder="Search clients..." getLabel={(c) => c.name}
                    />
                  </div>
                  <div className="cb-field">
                    <label className="cb-label">Role</label>
                    <select className="cb-select" value={row.role} onChange={(e) => updateRow(i, { role: e.target.value })}>
                      <option value="">Select a role</option>
                      {roles.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
                    </select>
                  </div>
                </div>
                <div className="cb-field">
                  <label className="cb-label">Does this use a standard template?</label>
                  <div className="cb-tabs" style={{ width: "fit-content" }}>
                    <button type="button" className={`cb-tab ${row.useTemplate === false ? "active" : ""}`} onClick={() => updateRow(i, { useTemplate: false })}>No, single task</button>
                    <button type="button" className={`cb-tab ${row.useTemplate === true ? "active" : ""}`} onClick={() => updateRow(i, { useTemplate: true, taskType: "" })}>Yes, use a template</button>
                  </div>
                </div>
                {row.useTemplate === false && (
                  <>
                    <div className="cb-field">
                      <label className="cb-label">Task type</label>
                      <select className="cb-select" value={row.taskType} onChange={(e) => updateRow(i, { taskType: e.target.value, helpedMemberId: e.target.value === BUILTIN_HELPING_TASK_TYPE ? row.helpedMemberId : "" })}>
                        <option value="">Select a task type</option>
                        {taskTypes.map((t) => <option key={t.id} value={t.name}>{t.name}</option>)}
                      </select>
                    </div>
                    {row.taskType === BUILTIN_HELPING_TASK_TYPE && (
                      <div className="cb-field">
                        <label className="cb-label">Helped / trained person <span style={{ color: "#C53B3B" }}>*</span></label>
                        <select className="cb-select" value={row.helpedMemberId} onChange={(e) => updateRow(i, { helpedMemberId: e.target.value })}>
                          <option value="">Select a person</option>
                          {members.filter((m) => m.id !== currentUser.id).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                        </select>
                      </div>
                    )}
                  </>
                )}
                {row.useTemplate === true && (
                  <>
                    <div className="cb-field">
                      <label className="cb-label">Template</label>
                      <SearchableSelect
                        options={templates} value={row.templateId}
                        onChange={(v) => updateRow(i, { templateId: v, selectedTaskIds: [], bankAccountByTaskId: {} })}
                        placeholder="Search templates..." getLabel={(t) => t.name} getSecondary={(t) => t.field}
                      />
                    </div>
                    {row.templateId && (
                      <div className="cb-field">
                        <label className="cb-label">Which tasks from this template?</label>
                        <div className="cb-checklist">
                          {templateTasks.length === 0 && (
                            <div className="cb-hint" style={{ padding: 10 }}>This template has no tasks yet.</div>
                          )}
                          {templateTasks.map((t) => (
                            <label key={t.id} className="cb-checklist-item">
                              <input
                                type="checkbox" className="cb-checkbox" checked={row.selectedTaskIds.includes(t.id)}
                                onChange={() => toggleTemplateTaskId(i, t.id)}
                              />
                              <div>
                                <div className="cb-checklist-name">{t.name}</div>
                                <div className="cb-checklist-meta">
                                  {t.task_type || "no task type"}
                                  {t.requires_bank_account ? " \u00b7 needs a bank account" : ""}
                                </div>
                                {row.selectedTaskIds.includes(t.id) && t.task_type === BUILTIN_HELPING_TASK_TYPE && (
                                  <select
                                    className="cb-select" style={{ marginTop: 6 }}
                                    value={row.helpedMemberByTaskId[t.id] || ""}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) => updateRow(i, { helpedMemberByTaskId: { ...row.helpedMemberByTaskId, [t.id]: e.target.value } })}
                                  >
                                    <option value="">Select who was helped / trained</option>
                                    {members.filter((m) => m.id !== currentUser.id).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                                  </select>
                                )}
                              </div>
                            </label>
                          ))}
                        </div>
                      </div>
                    )}
                    {bankTasks.length > 0 && (
                      <div className="cb-hint" style={{ marginBottom: 6 }}>
                        {!row.clientId ? "Pick a client above to choose a bank account." : null}
                      </div>
                    )}
                    {row.clientId && bankTasks.map((tt) => (
                      <div className="cb-field" key={tt.id}>
                        <label className="cb-label">Bank account for "{tt.name}"</label>
                        <select
                          className="cb-select"
                          value={resolvedBankAccountId(row, tt.id, clientAccounts)}
                          onChange={(e) => updateRow(i, { bankAccountByTaskId: { ...row.bankAccountByTaskId, [tt.id]: e.target.value } })}
                        >
                          <option value="">Select a bank account</option>
                          {clientAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                        </select>
                      </div>
                    ))}
                  </>
                )}
              </div>
            );
          })}
          {error && <div className="cb-error">{error}</div>}
        </div>
        <div className="cb-modal-foot">
          <button className="cb-btn cb-btn-ghost" onClick={onClose}>Cancel</button>
          <button className="cb-btn cb-btn-primary" disabled={busy} onClick={handleCreate}>
            {busy ? "Creating..." : "Create Tasks"}
          </button>
        </div>
      </div>
    </div>
  );
}

function SuggestedTasksSection({ currentUser, clients, templates, roles, taskTypes, bankAccounts, members, onCreateTasks }) {
  const [suggestions, setSuggestions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [showReview, setShowReview] = useState(false);

  const load = useCallback(async () => {
    if (!currentUser.google_calendar_connected) { setLoading(false); return; }
    setLoading(true);
    try {
      const data = await api.getSuggestedTasks();
      setSuggestions(data.suggestions || []);
    } catch (err) {
      setSuggestions([]);
    } finally {
      setLoading(false);
    }
  }, [currentUser.google_calendar_connected]);

  useEffect(() => { load(); }, [load]);

  if (!currentUser.google_calendar_connected) return null;
  if (!loading && suggestions.length === 0) return null;

  function toggle(id) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  // Removes just this one occurrence, using its own specific id, so a different day's
  // occurrence of the same recurring event is completely unaffected and still shows up
  async function handleDismissOccurrence(suggestion) {
    setSuggestions((prev) => prev.filter((s) => s.id !== suggestion.id));
    setSelectedIds((prev) => {
      if (!prev.has(suggestion.id)) return prev;
      const next = new Set(prev);
      next.delete(suggestion.id);
      return next;
    });
    try {
      await api.dismissSuggestedTask(suggestion.id);
    } catch (err) {
      // if this fails, it simply reappears the next time suggestions are reloaded
    }
  }

  // The deliberate, permanent action: excludes every occurrence of the same recurring
  // series, past and future, using the shared series id rather than this one instance's id
  async function handleDismissForever(suggestion) {
    const seriesId = suggestion.series_id || suggestion.id;
    setSuggestions((prev) => prev.filter((s) => (s.series_id || s.id) !== seriesId));
    setSelectedIds((prev) => {
      const idsInSeries = suggestions.filter((s) => (s.series_id || s.id) === seriesId).map((s) => s.id);
      if (!idsInSeries.some((id) => prev.has(id))) return prev;
      const next = new Set(prev);
      idsInSeries.forEach((id) => next.delete(id));
      return next;
    });
    try {
      await api.dismissSuggestedTask(seriesId);
    } catch (err) {
      // if this fails, it simply reappears the next time suggestions are reloaded
    }
  }

  const selected = suggestions.filter((s) => selectedIds.has(s.id));

  return (
    <div className="cb-group">
      <div className="cb-group-head">
        <div className="cb-group-title">Suggested Tasks</div>
        <div className="cb-group-count">{suggestions.length}</div>
      </div>
      <div className="cb-hint" style={{ margin: "0 0 8px" }}>
        From your calendar, events without a meeting link. These are only suggestions, nothing is tracked, started, or completed until you add them.
      </div>
      <div className="cb-card-list">
        {loading && <TableSkeleton rows={2} />}
        {!loading && suggestions.map((s) => (
          <label key={s.id} className="cb-checklist-item" style={{ cursor: "pointer", alignItems: "center" }}>
            <input type="checkbox" className="cb-checkbox" checked={selectedIds.has(s.id)} onChange={() => toggle(s.id)} />
            <div style={{ flex: 1 }}>
              <div className="cb-checklist-name">{s.summary}</div>
              <div className="cb-checklist-meta">
                {s.all_day ? "All day" : new Date(s.start).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}
              </div>
            </div>
            <button
              className="cb-icon-btn" title="Remove just this one, it can still come back tomorrow if recurring"
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); handleDismissOccurrence(s); }}
            >
              <Trash2 size={13} />
            </button>
            <button
              className="cb-icon-btn" title="Not needed, never suggest this again"
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); handleDismissForever(s); }}
            >
              <Ban size={13} />
            </button>
          </label>
        ))}
      </div>
      {selected.length > 0 && (
        <div style={{ marginTop: 10 }}>
          <button className="cb-btn cb-btn-primary" onClick={() => setShowReview(true)}>
            Add {selected.length} Selected to To Do
          </button>
        </div>
      )}
      {showReview && (
        <SuggestedTasksReviewModal
          suggestions={selected} clients={clients} templates={templates} roles={roles} taskTypes={taskTypes} bankAccounts={bankAccounts} members={members} currentUser={currentUser}
          onClose={() => setShowReview(false)}
          onDone={async () => {
            setShowReview(false);
            setSelectedIds(new Set());
            await load();
          }}
          onCreateTasks={onCreateTasks}
        />
      )}
    </div>
  );
}

function ChangeTaskClientModal({ task, clients, currentUser, roles, taskTypes, onSave, onClose }) {
  const expected = { client_id: task.client_id, name: task.name, role: task.role || "", task_type: task.task_type || "" };
  const [values, setValues] = useState(expected);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (key, value) => setValues(prev => ({ ...prev, [key]: value }));
  const options = clients.filter(client => !String(client.id).startsWith(UNASSIGNED_CLIENT_ID) &&
    client.name.trim().toLowerCase() !== "internal support" &&
    (!client.pod_id || currentUser.role === "super_admin" || client.pod_id === currentUser.pod_id || (currentUser.role === "admin" && !currentUser.pod_id)));
  const valid = values.name.trim() && options.some(c => c.id === values.client_id);
  async function save() {
    if (busy || !valid) return;
    setBusy(true); setError("");
    try { await onSave(task.id, { expected, values }); onClose(); }
    catch (err) { setError(err.message || "Could not edit task"); }
    finally { setBusy(false); }
  }
  return (
    <div className="cb-overlay" onMouseDown={e => { if (!busy && e.target === e.currentTarget) onClose(); }}>
      <div className="cb-modal" role="dialog" aria-modal="true" aria-label="Edit task">
        <div className="cb-modal-head"><div className="cb-modal-title">Edit task</div><button className="cb-icon-btn" aria-label="Close" disabled={busy} onClick={onClose}><X size={16}/></button></div>
        <div className="cb-modal-body">
          <div className="cb-field"><label className="cb-label">Client</label><SearchableSelect options={options} value={values.client_id} onChange={v => set("client_id", v)} placeholder="Search clients..." getLabel={c => c.name} getSecondary={c => c.code || ""}/></div>
          <div className="cb-field"><label className="cb-label">Task name</label><input className="cb-input" value={values.name} maxLength={240} disabled={busy || !!(task.source_template_task_id || task.source_template_name)} onChange={e => set("name", e.target.value)}/></div>
          <div className="cb-field"><label className="cb-label">Role</label><select className="cb-input" value={values.role} disabled={busy} onChange={e => set("role", e.target.value)}><option value="">Select role</option>{roles.map(r => <option key={r.id} value={r.name}>{r.name}</option>)}</select></div>
          <div className="cb-field"><label className="cb-label">Task type</label><select className="cb-input" value={values.task_type} disabled={busy} onChange={e => set("task_type", e.target.value)}><option value="">Select task type</option>{taskTypes.filter(t => !/helping|learning|meeting|training|colleague support|dext|bank reconciliation|bank processing/i.test(t.name)).map(t => <option key={t.id} value={t.name}>{t.name}</option>)}</select></div>
          <div style={{color:"var(--ink-soft)",fontSize:13}}>Recorded time, timer status and work period remain unchanged. Template names and incompatible work-period changes are protected.</div>
          {error && <div className="cb-error" role="alert">{error}</div>}
        </div>
        <div className="cb-modal-foot"><button className="cb-btn cb-btn-ghost" disabled={busy} onClick={onClose}>Cancel</button><button className="cb-btn cb-btn-primary" disabled={busy || !valid} onClick={save}>{busy ? "Saving..." : "Save changes"}</button></div>
      </div>
    </div>
  );
}

// Stable component (outside Dashboard) so timer refreshes do not remount the groups.
function DashboardTodoGroups({ items, allQueued, activeTasks, visibleTasks, permittedOwnerIds, now, scopeKey, searchQuery, empty, rowProps, onChangeClient, inProgressMode = false, submittedMode = false, focusMode = false, onSearchMatchIds }) {
  const preferenceKey = `clockbook.${submittedMode ? "submitted-today" : inProgressMode ? "in-progress" : "todo"}.expansion.v1:${scopeKey}`;
  const [expansion, setExpansion] = useState(() => {
    try { return readQueueExpansion(window.localStorage, preferenceKey); } catch (_) { return {}; }
  });
  const [workIndex, setWorkIndex] = useState(() => new Map());
  const loadedSignature = useRef(null);
  const searching = Boolean(searchQuery.trim());
  const matchedItems = searching ? items.filter(task => matchesDashboardSearch(task, searchQuery, workIndex.get(task.id), [taskClientLabel(task), taskDisplayHeading(task)])) : items;
  // Share the existing grouped search results, including authorised parent-work names,
  // with the quick switcher. No additional request or independent task data cache.
  const matchedIdsKey = searching && onSearchMatchIds ? JSON.stringify(matchedItems.map(task => task.id)) : "";
  useEffect(() => {
    if (onSearchMatchIds) onSearchMatchIds({query: searchQuery, scope: scopeKey, ids: matchedIdsKey ? JSON.parse(matchedIdsKey) : []});
  }, [onSearchMatchIds, searchQuery, scopeKey, matchedIdsKey]);
  const groups = groupQueuedTasks(matchedItems, workIndex, taskClientLabel);
  if (inProgressMode) groups.sort((a, b) => a.name.localeCompare(b.name));
  const activeClients = new Set((submittedMode ? [] : activeTasks).filter(t => t.status === "running").map(clientGroupKey));
  const isClientOpen = group => searching || (expansion[group.key] ?? (focusMode || inProgressMode || activeClients.has(group.key)));
  const isWorkOpen = work => searching || (expansion[work.key] ?? true);
  const anyOpen = groups.some(isClientOpen);
  const runningRows = rows => collapsedGroupTasks(rows, inProgressMode);
  const liveTasks = new Map(visibleTasks.map(t => [t.id, t]));
  // Use existing read-only Planner data only when a client is expanded. The
  // signature excludes elapsed time/segments: normal timer ticks and polling
  // do not trigger requests. Never block or hide the queue if Planner is unavailable.
  const queueKey = JSON.stringify(allQueued.map(t => t.id).sort());
  const statusKey = JSON.stringify(visibleTasks.map(t => JSON.stringify([t.id, t.status, t.client_id, t.owner_id])).sort());
  const ownerKey = JSON.stringify([...permittedOwnerIds].sort());
  const signature = JSON.stringify([queueKey, statusKey, ownerKey]);
  useEffect(() => {
    const ids = JSON.parse(queueKey);
    if (!ids.length) { loadedSignature.current = null; setWorkIndex(new Map()); return; }
    if ((!anyOpen && !searching) || loadedSignature.current === signature) return;
    let cancelled = false;
    const token = getToken();
    const timeout = setTimeout(() => {
      api.getPlanner().then(data => {
        if (!cancelled && getToken() === token) {
          setWorkIndex(indexQueuedPlannerWork(data?.work_items, ids, JSON.parse(ownerKey)));
          loadedSignature.current = signature;
        }
      }).catch(() => {
        if (!cancelled && getToken() === token) { loadedSignature.current = null; setWorkIndex(new Map()); }
      });
    }, 150);
    return () => { cancelled = true; clearTimeout(timeout); };
  }, [queueKey, ownerKey, signature, anyOpen, searching]);
  useEffect(() => {
    try { saveQueueExpansion(window.localStorage, preferenceKey, expansion); } catch (_) { /* storage is optional */ }
  }, [preferenceKey, expansion]);
  const toggle = (key, open) => setExpansion(previous => ({...previous, [key]: !open}));
  const setAll = open => setExpansion(previous => {
    const next = {...previous};
    for (const group of groups) {
      next[group.key] = open;
      for (const work of group.work) next[work.key] = open;
    }
    return next;
  });
  const renderRow = (task, grouped) => <TaskRow key={task.id} task={task} now={now} {...rowProps} onChangeClient={onChangeClient} hideClient hideTemplatePrefix={grouped} automationTask={!!workIndex.get(task.id)} />;
  const countLabel = n => `${n} ${n === 1 ? "task" : "tasks"}`;
  const groupTime = rows => formatHM(rows.reduce((sum, task) => sum + elapsedSeconds(task, now), 0));
  const deadlineLabel = value => value ? formatDate(`${value}T12:00:00`) : "";
  return <div className="cb-group cb-todo-grouped" data-tour={inProgressMode ? "task-list" : undefined}>
    <div className="cb-group-head cb-todo-head" data-tour={inProgressMode ? "task-list-head" : undefined}>
      <div className="cb-group-title">{submittedMode ? "Submitted today" : inProgressMode ? "In progress" : "To do today"}</div>
      <div className="cb-group-count">{searching ? `${matchedItems.length} of ${allQueued.length}` : matchedItems.length}</div>
      {groups.length > 0 && <span className="cb-todo-client-count">{groups.length} {groups.length === 1 ? "client" : "clients"}</span>}
      {groups.length > 0 && !searching && <div className="cb-todo-controls">
        <button type="button" className="cb-btn cb-btn-sm" onClick={() => setAll(true)}>Expand all</button>
        <button type="button" className="cb-btn cb-btn-sm" onClick={() => setAll(false)}>Collapse all</button>
      </div>}
    </div>
    <div className="cb-flat-list">
      {groups.length === 0 ? <div className="cb-empty">{empty}</div> : groups.map(group => {
        const open = isClientOpen(group);
        return <section key={group.key} className="cb-todo-client">
          <button type="button" className="cb-todo-disclosure cb-todo-client-head" aria-expanded={open} aria-disabled={searching || undefined} onClick={() => { if (!searching) toggle(group.key, open); }}>
            {open ? <ChevronDown size={16}/> : <ChevronRight size={16}/>}
            <Building2 size={15}/><span className="cb-todo-disclosure-name">{group.name}</span>
            {submittedMode && <span className="cb-todo-progress cb-mono" title="Total recorded time for these submitted tasks (all work dates)">{groupTime(group.items)}</span>}
            <span className="cb-todo-count">{countLabel(group.items.length)}</span>
          </button>
          {open && <div className="cb-todo-client-body">
            {group.work.map(work => {
              const workOpen = isWorkOpen(work);
              const progress = queueWorkProgress(work, liveTasks, permittedOwnerIds);
              return <div key={work.key} className="cb-todo-work">
                <button type="button" className="cb-todo-disclosure cb-todo-work-head" aria-expanded={workOpen} aria-disabled={searching || undefined} onClick={() => { if (!searching) toggle(work.key, workOpen); }}>
                  {workOpen ? <ChevronDown size={15}/> : <ChevronRight size={15}/>}
                  <span className="cb-todo-disclosure-name">{work.name || "Planned work"}</span>
                  {work.dueDate && <span className="cb-todo-due">Due {deadlineLabel(work.dueDate)}</span>}
                  {progress.total > 0 && <span className="cb-todo-progress" title="Completion for staff in this dashboard view">{progress.completed}/{progress.total} completed</span>}
                  {submittedMode && <span className="cb-todo-progress cb-mono" title="Total recorded time for these submitted tasks (all work dates)">{groupTime(work.items)}</span>}
                  <span className="cb-todo-count">{countLabel(work.items.length)}</span>
                </button>
                {(workOpen || runningRows(work.items).length > 0) && <div className="cb-todo-work-body">{(workOpen ? work.items : runningRows(work.items)).map(task => renderRow(task, true))}</div>}
              </div>;
            })}
            {group.independent.length > 0 && <div className="cb-todo-independent">
              {group.work.length > 0 && <div className="cb-todo-independent-head">Other tasks</div>}
              {group.independent.map(task => renderRow(task, false))}
            </div>}
          </div>}
          {!open && runningRows(group.items).length > 0 && <div className="cb-todo-client-body">{runningRows(group.items).map(task => renderRow(task, false))}</div>}
        </section>;
      })}
    </div>
  </div>;
}

function TeamCurrentTaskStatus({ runningTask, pausedTask }) {
  const task = runningTask || pausedTask;
  if (!task) return <span style={{ color: "var(--ink-soft)" }}>No timer running</span>;
  const client = taskClientLabel(task);
  return (
    <div className="cb-team-current-task">
      {runningTask ? (
        <span style={{ color: "var(--green)", fontWeight: 600 }}>
          <span className="cb-live-dot" style={{ display: "inline-block", marginRight: 6 }} />
          Tracking: {taskDisplayHeading(task)}
        </span>
      ) : <span>Paused: {taskDisplayHeading(task)}</span>}
      {client && <span className="cb-team-current-client"><Building2 size={12} aria-hidden="true"/>{client}</span>}
    </div>
  );
}

function Dashboard({ tasks: dashboardTasks, now, currentUser, members: dashboardMembers, pods = [], isAdmin, forceSelfOnly = false, onStart, onPause, onComplete, onDelete, onReassign, onReset, onCorrectClient, onNewTask, onAdHocMeeting, onManualHelp, onLearningDevelopment, clients, templates, roles, taskTypes, bankAccounts, onCreateTasks, timerActionPending = null, workspaceLogo = "", workspaceId = "", calamariConnected = false, personalUtilisation = null, demoAdmin = false, tourOpen = false, pageScope = "" }) {
  const {tasks, members} = dashboardDemoScope(dashboardTasks, dashboardMembers, currentUser, demoAdmin);
  const [clientCorrection, setClientCorrection] = useState(null);
  const correctionScope = `${workspaceId}:${currentUser.id}:${currentUser.role}`;
  const openClientCorrection = (task) => setClientCorrection({ task, scope: correctionScope });
  useEffect(() => { setClientCorrection(null); }, [correctionScope]);
  const [viewFilter, setViewFilter] = useState(() => readNavigation(pageScope).dashboardView); // "everyone" | "mine" | "my-tasks" | "team" | a member id
  // A refresh restores only the personal focus view. Do not persist team/member selections.
  useEffect(() => {
    saveNavigation(pageScope, {page: "dashboard", dashboardView: viewFilter === "my-tasks" ? "my-tasks" : "mine"});
  }, [pageScope, viewFilter]);
  const focusTasks = viewFilter === "my-tasks";
  const [focusedMemberChoice, setFocusedMemberChoice] = useState(null);
  // A replayed general tour needs the ordinary Dashboard controls; leave focus mode first.
  useEffect(() => { if (tourOpen && focusTasks) setViewFilter("mine"); }, [tourOpen, focusTasks]);
  const [teamPodFilter, setTeamPodFilter] = useState(""); // Team View only; empty means all accessible pods
  const [teamLeaveStatuses, setTeamLeaveStatuses] = useState({});
  const [teamLeaveDetails, setTeamLeaveDetails] = useState({});
  const localClock = userLocalClock(new Date(now), currentUser.timezone_name);
  useEffect(() => {
    if (!calamariConnected || viewFilter !== "team" || !(isAdmin || currentUser.role === "admin" || currentUser.role === "super_admin") || forceSelfOnly) return;
    let cancelled = false;
    setTeamLeaveStatuses({});
    setTeamLeaveDetails({});
    api.getTeamLeaveToday().then((response) => {
      if (!cancelled) { setTeamLeaveStatuses(response?.statuses || {}); setTeamLeaveDetails(response?.details || {}); }
    }).catch(() => {
      if (!cancelled) { setTeamLeaveStatuses({}); setTeamLeaveDetails({}); }
    });
    return () => { cancelled = true; };
  }, [viewFilter, currentUser.id, currentUser.role, currentUser.pod_id, workspaceId, forceSelfOnly, isAdmin, calamariConnected, localClock.year, localClock.month, localClock.day]);

  const [showActiveOnly, setShowActiveOnly] = useState(false);
  const [taskSearch, setTaskSearch] = useState("");
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);
  const [progressSearchMatches, setProgressSearchMatches] = useState(null);
  const [todoSearchMatches, setTodoSearchMatches] = useState(null);
  const quickSearchRef = useRef(null);
  const pendingOwnSearchFocus = useRef(false);
  const dashboardControlsRef = useRef(null);
  const dashboardRef = useRef(null);
  useEffect(() => { setQuickSearchOpen(false); }, [viewFilter, correctionScope]);
  const birthday = useBirthday(currentUser, localClock);
  const firstName = (currentUser.name || "there").trim().split(/\s+/)[0];
  const isSuperAdmin = currentUser.role === "super_admin";
  const canSeeSuperAdmins = isSuperAdmin || hasAdditionalPermission(currentUser, ACCESS_PERMISSION.MANAGE_SUPER_ADMINS);
  const canUseTeamView = isAdmin || currentUser.role === "admin" || currentUser.role === "super_admin";
  const canViewTeamUtilisation = canUseTeamView && !forceSelfOnly;
  const [showTeamUtilisation, setShowTeamUtilisation] = useState(true);
  const [teamUtilisationPeriod, setTeamUtilisationPeriod] = useState("today");
  const teamUtilisationScope = JSON.stringify([workspaceId, currentUser.id, currentUser.role, currentUser.pod_id, currentUser.additional_permissions, demoAdmin]);


  // The selector uses only members from the active workspace and the Admin's authorised pod.
  // Super Admins retain workspace-wide visibility regardless of their own pod assignment.
  const pickableMembers = members.filter((m) =>
    m.id !== currentUser.id &&
    (isSuperAdmin || (
      (canSeeSuperAdmins || m.role !== "super_admin") &&
      (!currentUser.pod_id || String(m.pod_id || "") === String(currentUser.pod_id))
    ))
  );
  // Focused employee selection is transient and must resolve against the current
  // authorised picker list on every render, not a remembered member object.
  const canPickFocusedMember = canUseTeamView && isAdmin && !forceSelfOnly;
  const focusedMemberScope = JSON.stringify([pageScope, teamUtilisationScope, forceSelfOnly, isAdmin]);
  const focusedMember = resolveFocusedDashboardMember({
    focusTasks, canPickFocusedMember, scope: focusedMemberScope, choice: focusedMemberChoice, pickableMembers,
  });
  useEffect(() => {
    if (focusedMemberChoice && !focusedMember) setFocusedMemberChoice(null);
  }, [focusedMemberChoice, focusedMember]);
  const chooseFocusedMember = (memberId) => {
    setFocusedMemberChoice(canPickFocusedMember && pickableMembers.some(m => m.id === memberId)
      ? {scope: focusedMemberScope, memberId} : null);
    setTaskSearch("");
    setQuickSearchOpen(false);
  };
  // Ctrl+K is always personal. Manual search continues to filter the active view.
  const ownTaskSearch = !showActiveOnly && (
    (viewFilter === "mine" && (isAdmin || forceSelfOnly || tasks.every(t => t.owner_id === currentUser.id))) ||
    (focusTasks && !focusedMember)
  );
  useEffect(() => {
    const focusDashboardSearch = (event) => {
      if (event.defaultPrevented || event.repeat || event.isComposing || !event.ctrlKey ||
        event.altKey || event.shiftKey || event.metaKey || event.key.toLowerCase() !== "k") return;
      if (tourOpen || document.querySelector('.cb-overlay, [role="dialog"][aria-modal="true"]')) return;
      if (!ownTaskSearch) {
        event.preventDefault();
        pendingOwnSearchFocus.current = true;
        setFocusedMemberChoice(null);
        setShowActiveOnly(false);
        setViewFilter("my-tasks");
        setTaskSearch("");
        setQuickSearchOpen(false);
        return;
      }
      const input = quickSearchRef.current?.querySelector('input[type="search"]');
      if (!input || input.disabled || !input.getClientRects().length) return;
      event.preventDefault();
      input.focus();
      input.select();
      setQuickSearchOpen(true);
    };
    window.addEventListener("keydown", focusDashboardSearch);
    return () => window.removeEventListener("keydown", focusDashboardSearch);
  }, [tourOpen, ownTaskSearch]);
  // On a view change, wait for the personal input to be committed before focusing it.
  useEffect(() => {
    if (!pendingOwnSearchFocus.current) return;
    if (tourOpen || document.querySelector('.cb-overlay, [role="dialog"][aria-modal="true"]')) {
      pendingOwnSearchFocus.current = false;
      return;
    }
    if (!ownTaskSearch) return;
    pendingOwnSearchFocus.current = false;
    const input = quickSearchRef.current?.querySelector('input[type="search"]');
    if (!input || input.disabled || !input.getClientRects().length) return;
    input.focus();
    input.select();
    setQuickSearchOpen(true);
  }, [ownTaskSearch, tourOpen]);
  const viewedMember = focusTasks ? null : pickableMembers.find((m) => m.id === viewFilter);
  const selectedUtilisationMember = canViewTeamUtilisation && viewedMember ? viewedMember : null;
  const teamUtilisation = useTeamUtilisation(teamUtilisationScope, canViewTeamUtilisation && !showActiveOnly && ((viewFilter === "team" && showTeamUtilisation) || !!selectedUtilisationMember), demoAdmin);
  const selectedUtilisationData = selectedUtilisationMember ? teamUtilisation?.members?.[selectedUtilisationMember.id] : null;
  const selectedUtilisationSnapshot = selectedUtilisationMember ? { enabled: true, data: selectedUtilisationData, unavailable: !!teamUtilisation && (!selectedUtilisationData || teamUtilisation.unavailable) } : null;
  useEffect(() => {
    if (!["everyone", "mine", "my-tasks", "team"].includes(viewFilter) && !viewedMember) {
      setViewFilter("mine");
    }
  }, [viewFilter, viewedMember]);

  const visibleTasks = (() => {
    if (forceSelfOnly) return tasks.filter((t) => t.owner_id === currentUser.id);
    if (focusTasks) return tasks.filter((t) => t.owner_id === (focusedMember?.id || currentUser.id));
    if (!isAdmin || viewFilter === "everyone" || viewFilter === "team") return tasks;
    if (viewFilter === "mine") return tasks.filter((t) => t.owner_id === currentUser.id);
    if (!viewedMember) return tasks.filter((t) => t.owner_id === currentUser.id);
    return tasks.filter((t) => t.owner_id === viewedMember.id);
  })();

  const todo = visibleTasks.filter(t => visibleToday(t, userLocalClock(new Date(now), members.find(m => m.id === t.owner_id)?.timezone_name || currentUser.timezone_name).dayKey));
  const inProgress = visibleTasks.filter((t) => t.status === "running" || t.status === "paused");
  const normalizedTaskSearch = taskSearch.trim().toLowerCase();
  const taskGroupScope = JSON.stringify([workspaceId, currentUser.id, currentUser.role, currentUser.pod_id, forceSelfOnly, demoAdmin, viewFilter, currentUser.additional_permissions, ...(focusedMember ? [focusedMember.id] : [])]);
  const quickMatches = (items, matches) => {
    if (!normalizedTaskSearch) return [];
    const groupedIds = new Set(matches?.query === taskSearch && matches?.scope === taskGroupScope ? matches.ids : []);
    return items.filter(task => groupedIds.has(task.id) || matchesDashboardSearch(task, taskSearch, null, [taskClientLabel(task), taskDisplayHeading(task)]));
  };
  const quickProgress = quickMatches(inProgress, progressSearchMatches).sort((a,b) => Number(b.status === "running") - Number(a.status === "running"));
  const quickTodo = quickMatches(todo, todoSearchMatches);
  const quickDropdownOpen = quickSearchOpen && Boolean(normalizedTaskSearch);
  const clearDashboardSearch = () => { setTaskSearch(""); setQuickSearchOpen(false); quickSearchRef.current?.querySelector("input")?.focus(); };
  const revealDashboardTask = task => {
    setQuickSearchOpen(false);
    // Searching already expands matching groups. Focus the actual row without
    // changing its status; scroll only enough to clear the sticky controls.
    const row = Array.from(dashboardRef.current?.querySelectorAll("[data-task-id]") || []).find(node => node.dataset.taskId === String(task.id));
    if (!row) return;
    row.focus({preventScroll:true});
    const container = row.closest(".cb-content");
    const headerBottom = dashboardControlsRef.current?.getBoundingClientRect().bottom || 0;
    const bounds = row.getBoundingClientRect();
    if (container) {
      const top = Math.max(headerBottom, container.getBoundingClientRect().top) + 8;
      const bottom = container.getBoundingClientRect().bottom - 8;
      if (bounds.top < top) container.scrollBy({top:bounds.top - top});
      else if (bounds.bottom > bottom) container.scrollBy({top:Math.min(bounds.top - top, bounds.bottom - bottom)});
    }
  };
  const quickTimerAction = task => {
    // Use the current visible task object and the very same handlers as TaskRow.
    if (task.owner_id !== currentUser.id || timerActionPending) return;
    setQuickSearchOpen(false);
    setTaskSearch("");
    if (task.status === "running") onPause(task.id);
    else if (task.status === "todo" || task.status === "paused") onStart(task);
  };

  const queueProgressOwners = focusTasks
    ? [focusedMember?.id || currentUser.id]
    : forceSelfOnly || !isAdmin || viewFilter === "mine"
    ? [currentUser.id]
    : viewFilter === "everyone" ? [currentUser.id, ...pickableMembers.map(m => m.id)]
      : [viewedMember?.id || currentUser.id];
  const submittedToday = visibleTasks
    .filter((t) => t.status === "submitted" && isToday(t.submitted_at))
    .sort((a, b) => new Date(b.submitted_at) - new Date(a.submitted_at));

  // Keep the dashboard summary in sync with the person being viewed.
  // "Everyone" keeps the existing behavior of showing the signed-in person's own summary.
  const statsMember = viewedMember || currentUser;
  const statsTasks = tasks.filter((t) => t.owner_id === statsMember.id);
  const todaySeconds = statsTasks.reduce((sum, t) => sum + elapsedSecondsToday(t, now, statsMember), 0);
  const myRunningCount = statsTasks.filter((t) => t.status === "running" || t.status === "paused").length;
  const mySubmittedTodayCount = statsTasks.filter((t) => t.status === "submitted" && isToday(t.submitted_at)).length;
  const activeNowCount = tasks.filter((t) => t.status === "running").length;

  const teamMembers = canUseTeamView
    ? (isSuperAdmin
        ? members
        : members.filter((member) => (canSeeSuperAdmins || member.role !== "super_admin") && (member.role === "super_admin" || !currentUser.pod_id || member.pod_id === currentUser.pod_id)))
    : [];

  // Super Admins can filter Team View regardless of their assigned pod.
  // Other Admins can filter only when they have no assigned pod.
  const canFilterTeamPods = canUseTeamView && !forceSelfOnly && (isSuperAdmin || !currentUser.pod_id);
  const teamPodOptions = (pods || []).filter((pod) => teamMembers.some((member) => String(member.pod_id || "") === String(pod.id)));
  const filteredTeamMembers = canFilterTeamPods && teamPodFilter
    ? teamMembers.filter((member) => String(member.pod_id || "") === teamPodFilter)
    : teamMembers;

  const teamRows = filteredTeamMembers
        .map((member) => {
          const memberTasks = tasks.filter((t) => t.owner_id === member.id);
          const trackedToday = memberTasks.reduce((sum, t) => sum + elapsedSecondsToday(t, now, member), 0);
          const inProgressCount = memberTasks.filter((t) => t.status === "running" || t.status === "paused").length;
          const submittedTodayCount = memberTasks.filter((t) => t.status === "submitted" && isToday(t.submitted_at)).length;
          const runningTask = memberTasks.find((t) => t.status === "running");
          const pausedTask = !runningTask ? memberTasks.find((t) => t.status === "paused") : null;
          return { member, trackedToday, inProgressCount, submittedTodayCount, runningTask, pausedTask };
        })
        .sort((a, b) => a.member.name.localeCompare(b.member.name));

  if (showActiveOnly) {
    const runningTasks = tasks.filter((t) => t.status === "running");
    const byOwner = {};
    for (const t of runningTasks) {
      const owner = members.find((m) => m.id === t.owner_id);
      const label = owner ? owner.name : "Unknown";
      if (!byOwner[label]) byOwner[label] = [];
      byOwner[label].push(t);
    }
    const ownerNames = Object.keys(byOwner).sort();
    return (
      <div>
        <div className="cb-page-head">
          <div>
            <div className="cb-page-title cb-serif">Active right now</div>
            <div className="cb-page-sub">{!isSuperAdmin && currentUser.pod_id ? "Everyone currently running a timer in your permitted pod." : "Everyone currently running a timer in your permitted workspace."}</div>
          </div>
          <button className="cb-btn" onClick={() => setShowActiveOnly(false)}>Back to dashboard</button>
        </div>
        <div className="cb-group">
          <div className="cb-flat-list">
            {runningTasks.length === 0 ? (
              <div className="cb-empty">Nobody has a timer running right now.</div>
            ) : (
              ownerNames.map((name) => (
                <Fragment key={name}>
                  <div className="cb-client-subgroup-head"><Building2 size={12} />{name}</div>
                  {byOwner[name].map((t) => (
                    <TaskRow key={t.id} task={t} now={now} currentUser={currentUser} members={members}
                      onStart={onStart} onPause={onPause} onComplete={onComplete} onDelete={onDelete} onReassign={onReassign} onReset={onReset} onChangeClient={openClientCorrection} timerActionPending={timerActionPending} />
                  ))}
                </Fragment>
              ))
            )}
          </div>
        </div>
      </div>
    );
  }


  const renderQuickResults = (label, items) => items.length > 0 && <div className="cb-quick-task-group" key={label}>
    <div className="cb-quick-task-heading">{label}</div>
    {items.map(task => {
      const mine = task.owner_id === currentUser.id;
      const owner = members.find(member => member.id === task.owner_id);
      const action = task.status === "running" ? "Pause" : task.status === "paused" ? "Resume" : "Start";
      return <div className="cb-quick-task-row" key={task.id}>
        <button type="button" className="cb-quick-task-name" title={taskDisplayHeading(task)} onClick={() => revealDashboardTask(task)}>
          <span>{taskDisplayHeading(task)}</span>
          <small>{taskClientLabel(task)}{!mine && owner ? " · " + owner.name : ""}</small>
          {task.status !== "todo" && <small className="cb-quick-task-status">{task.status === "running" ? "Running" : "Paused"} · {formatHM(elapsedSeconds(task, now))}</small>}
        </button>
        {mine && <button type="button" className={`cb-btn cb-btn-sm ${task.status === "running" ? "" : "cb-btn-primary"}`} disabled={Boolean(timerActionPending)} onClick={() => quickTimerAction(task)} aria-label={`${action} ${taskDisplayHeading(task)}`}>
          {task.status === "running" ? <Pause size={13}/> : <Play size={13}/>} {action}
        </button>}
      </div>;
    })}
  </div>;

  const taskSearchControl = (
    <div data-tour="task-search" className="cb-dashboard-task-search" ref={quickSearchRef}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setQuickSearchOpen(false); }}
      onKeyDown={event => { if (event.key === "Escape" && quickDropdownOpen) { event.preventDefault(); event.stopPropagation(); quickSearchRef.current?.querySelector("input")?.focus(); setQuickSearchOpen(false); } }}>
      <div className="cb-quick-task-input">
        <Search size={16} aria-hidden="true" />
        <input spellCheck={false} lang="en"
          className="cb-input" type="search"
          aria-label="Search client or task" aria-keyshortcuts={ownTaskSearch ? "Control+K" : undefined} placeholder="Search client or task…"
          aria-expanded={quickDropdownOpen} aria-controls={quickDropdownOpen ? "dashboard-quick-results" : undefined}
          value={taskSearch}
          onFocus={() => setQuickSearchOpen(true)}
          onClick={() => setQuickSearchOpen(true)}
          onChange={e => { setTaskSearch(e.target.value); setQuickSearchOpen(true); }}
          style={{ width: "100%", paddingLeft: 36, paddingRight: taskSearch ? (ownTaskSearch ? 92 : 36) : (ownTaskSearch ? 66 : 12) }}
        />
        {taskSearch && <button type="button" aria-label="Clear task search" title="Clear search" className="cb-quick-task-clear" style={ownTaskSearch ? undefined : {right: 7}} onClick={clearDashboardSearch}><X size={15}/></button>}
        {ownTaskSearch && <kbd className="cb-quick-task-shortcut" aria-hidden="true">Ctrl+K</kbd>}
      </div>
      {quickDropdownOpen && <div id="dashboard-quick-results" className="cb-quick-task-results" role="region" aria-label="Matching active tasks">
        {renderQuickResults("In progress", quickProgress)}
        {renderQuickResults("To do today", quickTodo)}
        {!quickProgress.length && !quickTodo.length && <div className="cb-quick-task-empty">No matching in-progress or to-do tasks.</div>}
      </div>}
    </div>
  );

  return (
    <div ref={dashboardRef} className={`cb-dashboard${focusTasks ? " cb-dashboard-focus" : ""}`} style={{ position: "relative" }}>
      <div className="cb-dashboard-sticky" ref={dashboardControlsRef}>
            <div className="cb-dashboard-view-controls">
              <div className="cb-tabs cb-dashboard-segments" role="group" aria-label="Dashboard view">
                {canUseTeamView && <button type="button" className={`cb-tab ${viewFilter === "everyone" ? "active" : ""}`} aria-pressed={viewFilter === "everyone"} onClick={() => setViewFilter("everyone")}><Users size={14} aria-hidden="true"/>Everyone</button>}
                <button type="button" className={`cb-tab ${viewFilter === "mine" ? "active" : ""}`} aria-pressed={viewFilter === "mine"} onClick={() => setViewFilter("mine")}><UserRound size={14} aria-hidden="true"/>Just me</button>
                <button type="button" className={`cb-tab ${focusTasks ? "active" : ""}`} aria-pressed={focusTasks} onClick={() => { if (focusTasks && focusedMember) chooseFocusedMember(""); setViewFilter("my-tasks"); }}><ListTodo size={14} aria-hidden="true"/>My tasks</button>
                {canUseTeamView && <button type="button" className={`cb-tab ${viewFilter === "team" ? "active" : ""}`} aria-pressed={viewFilter === "team"} onClick={() => setViewFilter("team")}><LayoutGrid size={14} aria-hidden="true"/>Team View</button>}
              </div>
              {canUseTeamView && (!focusTasks || canPickFocusedMember) && pickableMembers.length > 0 && (
                <div className="cb-dashboard-person-picker">
                  <SearchableSelect
                    options={pickableMembers}
                    value={(focusTasks ? focusedMember : viewedMember)?.id || ""}
                    onChange={(memberId) => focusTasks ? chooseFocusedMember(memberId) : setViewFilter(memberId || "everyone")}
                    allowClear={focusTasks}
                    clearLabel="My own tasks"
                    placeholder="Or pick someone..."
                    getLabel={(member) => member.name}
                  />
                  <ChevronDown className="cb-dashboard-picker-chevron" size={14} aria-hidden="true"/>
                </div>
              )}
            </div>
        {viewFilter !== "team" && taskSearchControl}
      </div>
      {focusTasks && focusedMember && <div className="cb-dashboard-focused-member-heading">
        <div className="cb-page-title cb-serif">{focusedMember.name}’s tasks</div>
        <button type="button" className="cb-btn cb-btn-sm" onClick={() => chooseFocusedMember("")}>Back to my tasks</button>
      </div>}
      {!focusTasks && <div className="cb-page-head cb-dashboard-header">
        <div className="cb-dashboard-greeting">
          <div className="cb-page-title cb-serif">{birthday.isBirthday ? `Happy Birthday, ${firstName}! 🎉` : `${greetingForHour(localClock.hour)}, ${firstName} ${localClock.hour >= 5 && localClock.hour < 12 ? "☀️" : localClock.hour >= 17 || localClock.hour < 5 ? "🌙" : ""}`}</div>
          <div className="cb-page-sub">{birthday.isBirthday ? (birthday.wish || "Wishing you a wonderful year filled with happiness, growth, and meaningful moments.") : localClock.date}</div>
        </div>
          <div className="cb-dashboard-actions">
            <button className="cb-btn" data-tour="ad-hoc-meeting" onClick={onAdHocMeeting}><Video size={15} />Ad hoc meeting</button>
            <button className="cb-btn" onClick={onLearningDevelopment}><GraduationCap size={15} />Learning & Development</button>
            <button className="cb-btn" data-tour="helper" onClick={onManualHelp}><HeartHandshake size={15} />Helper</button>
            <button className="cb-btn cb-btn-primary" data-tour="new-task-button" onClick={onNewTask}><Plus size={15} />New task</button>
          </div>
      </div>}

      {!focusTasks && <PerspectiveCard user={currentUser} clock={localClock}/>}
      <HolidayAnnouncement scope={pageScope+":"+currentUser.id} dayKey={localClock.dayKey}/>
      <SeasonalExperience user={currentUser} workspaceId={workspaceId} logo={workspaceLogo} now={now} birthdayIsOpen={birthday.birthdayOpen}/>
      {birthday.birthdayOpen && <BirthdayCelebration firstName={firstName} onClose={birthday.dismissBirthday} workspaceLogo={workspaceLogo} wish={birthday.wish}/>}
      {canUseTeamView && viewFilter === "team" && (
        <div className="cb-table-wrap" style={{ marginBottom: 18 }}>
          {canFilterTeamPods && teamPodOptions.length > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderBottom: "1px solid var(--line)" }}>
              <label htmlFor="dashboard-team-pod-filter" style={{ fontWeight: 600, fontSize: 13 }}>Filter by Pod</label>
              <select
                id="dashboard-team-pod-filter"
                className="cb-input"
                style={{ maxWidth: 240, minWidth: 160 }}
                value={teamPodFilter}
                onChange={(event) => setTeamPodFilter(event.target.value)}
              >
                <option value="">All permitted pods</option>
                {teamPodOptions.map((pod) => <option key={pod.id} value={String(pod.id)}>{pod.name}</option>)}
              </select>
            </div>
          )}
          {canViewTeamUtilisation && <div className="cb-team-utilisation-controls">
            <label><input type="checkbox" checked={showTeamUtilisation} onChange={e => setShowTeamUtilisation(e.target.checked)}/> Show utilisation</label>
            {showTeamUtilisation && <div className="cb-personal-period" role="group" aria-label="Team utilisation period">
              {[["today", "Today"], ["week", "Week to date"]].map(([key,label]) => <button key={key} type="button" className={`cb-btn cb-btn-sm${teamUtilisationPeriod === key ? " cb-btn-primary" : ""}`} aria-pressed={teamUtilisationPeriod === key} onClick={() => setTeamUtilisationPeriod(key)}>{label}</button>)}
            </div>}

          </div>}
          <table className="cb-table">
            <thead>
              <tr>
                <th>Team member</th>
                <th className="num">Tracked today</th>
                <th className="num">In progress</th>
                <th className="num">Submitted today</th>
                <th>Current status</th>
                {calamariConnected && <th>Leave today</th>}
              </tr>
            </thead>
            <tbody>
              {teamRows.map(({ member, trackedToday, inProgressCount, submittedTodayCount, runningTask, pausedTask }) => {
                return (
                  <Fragment key={member.id}>
                  <tr
                    style={{ cursor: "pointer" }}
                    title={`Open ${member.name}'s dashboard`}
                    onClick={() => setViewFilter(member.id === currentUser.id ? "mine" : member.id)}
                  >
                    <td style={{ fontWeight: 600 }}>{member.name}</td>
                    <td className="num cb-mono">{formatHM(trackedToday)}</td>
                    <td className="num cb-mono">{inProgressCount}</td>
                    <td className="num cb-mono">{submittedTodayCount}</td>
                    <td><TeamCurrentTaskStatus runningTask={runningTask} pausedTask={pausedTask}/></td>
                    {calamariConnected && <td>
                      {teamLeaveStatuses[member.id] === "on_leave" ? <span style={{ color: teamLeaveDetails[member.id]?.full_day === false ? "#946000" : "var(--green)", fontWeight: 600 }}>{teamLeaveDetails[member.id]?.label || "On leave"}</span>
                        : teamLeaveStatuses[member.id] === "not_on_leave" ? <span style={{ color: "var(--ink-soft)" }}>Not on leave</span>
                        : <span style={{ color: "var(--ink-faint)" }}>Unavailable</span>}
                    </td>}
                  </tr>
                  {canViewTeamUtilisation && showTeamUtilisation && (!teamUtilisation || teamUtilisation.unavailable || teamUtilisation.members?.[member.id]) && <tr className="cb-team-utilisation-row"><td colSpan={calamariConnected ? 6 : 5}>{!teamUtilisation ? <TeamUtilisationSkeleton/> : teamUtilisation.unavailable ? <div className="cb-team-utilisation" role="status"><div className="cb-hint">Utilisation temporarily unavailable</div></div> : <TeamUtilisationBars data={teamUtilisation.members[member.id]} period={teamUtilisationPeriod}/>}</td></tr>}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {viewFilter !== "team" && (
        <>
      {!focusTasks && <>
      <div className="cb-stats cb-dashboard-stats">
        <div className="cb-stat">
          <div className="cb-stat-num cb-mono">{formatHM(todaySeconds)}</div>
          <div className="cb-stat-label">Tracked today ({statsMember.name.split(" ")[0]})</div>
        </div>
        <div className="cb-stat">
          <div className="cb-stat-num">{myRunningCount}</div>
          <div className="cb-stat-label">{viewedMember ? `${viewedMember.name.split(" ")[0]}'s tasks in progress` : "Your tasks in progress"}</div>
        </div>
        <div className="cb-stat">
          <div className="cb-stat-num">{mySubmittedTodayCount}</div>
          <div className="cb-stat-label">Submitted today</div>
        </div>
        {isAdmin && (
          <div
            className="cb-stat" style={{ cursor: "pointer" }} tabIndex={0} role="button"
            onClick={() => setShowActiveOnly(true)} title="See everyone currently running a timer"
            onKeyDown={(e) => { if (e.key === "Enter") setShowActiveOnly(true); }}
          >
            <div className="cb-stat-num" style={{ display: "flex", alignItems: "center", gap: 6, color: "var(--green)" }}>
              <span className="cb-live-dot" />
              {activeNowCount}
            </div>
            <div className="cb-stat-label" style={{ color: "var(--green)", textDecoration: "underline", textUnderlineOffset: "2px" }}>Active right now</div>
          </div>
        )}
      </div>

      <PersonalUtilisation key={`${workspaceId}:${selectedUtilisationMember?.id || currentUser.id}`} snapshot={selectedUtilisationMember ? selectedUtilisationSnapshot : personalUtilisation} memberName={selectedUtilisationMember?.name} />
      </>}

      <DashboardTodoGroups
        key={`progress:${taskGroupScope}`}
        scopeKey={taskGroupScope}
        focusMode={focusTasks}
        onSearchMatchIds={setProgressSearchMatches}
        inProgressMode
        items={[...inProgress].sort((a, b) => Number(b.status === "running") - Number(a.status === "running"))}
        allQueued={inProgress} activeTasks={inProgress} visibleTasks={visibleTasks} permittedOwnerIds={queueProgressOwners} now={now} searchQuery={taskSearch}
        empty={normalizedTaskSearch ? "No in-progress tasks match your search." : "Nothing running or paused. Start a task below to begin tracking."}
        onChangeClient={openClientCorrection}
        rowProps={{currentUser, members, onStart, onPause, onComplete, onDelete, onReassign, onReset, timerActionPending}}
      />

      <DashboardTodoGroups
        key={taskGroupScope}
        scopeKey={taskGroupScope}
        focusMode={focusTasks}
        onSearchMatchIds={setTodoSearchMatches}
        items={todo} allQueued={todo} activeTasks={inProgress} visibleTasks={visibleTasks} permittedOwnerIds={queueProgressOwners} now={now} searchQuery={taskSearch}
        empty={normalizedTaskSearch ? `No tasks for today match "${taskSearch.trim()}".` : <span><span className="cb-empty-title">No tasks for today</span><br />Plan available work in Planner or add a new task.</span>}
        onChangeClient={openClientCorrection}
        rowProps={{currentUser, members, onStart, onPause, onComplete, onDelete, onReassign, onReset, timerActionPending}}
      />

      {!focusTasks && (!isAdmin || viewFilter === "mine") && (
        <SuggestedTasksSection
          currentUser={currentUser} clients={clients} templates={templates} roles={roles} taskTypes={taskTypes} bankAccounts={bankAccounts} members={members}
          onCreateTasks={onCreateTasks}
        />
      )}

      {(!focusTasks || focusedMember) && <DashboardTodoGroups
        key={`submitted:${taskGroupScope}`}
        scopeKey={taskGroupScope}
        focusMode={focusTasks}
        submittedMode
        items={submittedToday} allQueued={submittedToday} activeTasks={[]} visibleTasks={visibleTasks} permittedOwnerIds={queueProgressOwners} now={now} searchQuery={taskSearch}
        empty={normalizedTaskSearch ? "No submitted tasks match your search." : "Nothing submitted yet today."}
        onChangeClient={openClientCorrection}
        rowProps={{currentUser, members, onStart, onPause, onComplete, onDelete, onReassign, onReset, timerActionPending}}
      />}
        </>
      )}
      {clientCorrection?.scope === correctionScope && <ChangeTaskClientModal key={`${correctionScope}:${clientCorrection.task.id}`} task={clientCorrection.task} clients={clients} roles={roles} taskTypes={taskTypes} currentUser={currentUser} onSave={onCorrectClient} onClose={() => setClientCorrection(null)} />}
    </div>
  );
}

const PAY_PERIOD_LIMITS = { weekly: 52, fortnightly: 26, monthly: 12 };
const PERIOD_TYPE_OPTIONS = [
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "fortnightly", label: "Fortnightly" },
  { value: "monthly", label: "Monthly" },
  { value: "bi_monthly", label: "Bi-monthly" },
  { value: "quarterly", label: "Quarterly" },
  { value: "year", label: "Year" },
  { value: "custom", label: "Custom range" },
];
const GENERIC_PERIOD_TYPE_OPTIONS = PERIOD_TYPE_OPTIONS;
const TEMPLATE_CATEGORY_OPTIONS = [
  "Tax",
  "Bookkeeping",
  "Payroll",
  "Year-End Accounts",
  "Company Secretarial / CRO",
  "Onboarding",
  "Admin",
  "Training",
  "Meetings",
  "Other",
];

function isBookkeepingWork(task, template = null) {
  const haystack = [
    task?.name, task?.task_type, task?.source_template_name,
    template?.name, template?.field,
  ].filter(Boolean).join(" ").toLowerCase();
  return haystack.includes("bookkeep") || haystack.includes("book keeping");
}

function taskNamePlaceholder(template = null, taskType = "") {
  const haystack = [template?.name, template?.field, taskType].filter(Boolean).join(" ").toLowerCase();
  if (haystack.includes("bookkeep") || haystack.includes("book keeping")) return "e.g. Bank reconciliation";
  if (haystack.includes("payroll")) return "e.g. Payroll processing";
  return "e.g. Task name";
}

function monthInputValue(period) {
  if (period?.start && /^\d{4}-\d{2}/.test(period.start)) return period.start.slice(0, 7);
  const year = period?.year || new Date().getFullYear();
  const month = String(new Date().getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function payPeriodLabel(type, number) {
  if (!type || !number) return "";
  if (type === "weekly") return `Week ${number}`;
  if (type === "fortnightly") return `Fortnight ${number}`;
  if (type === "monthly") return `Month ${number}`;
  return "";
}

function periodNumberLimit(type) {
  if (type === "weekly") return 52;
  if (type === "fortnightly") return 26;
  if (type === "monthly") return 12;
  if (type === "bi_monthly") return 6;
  if (type === "quarterly") return 4;
  return 0;
}

function periodNumberLabel(type, number) {
  if (!number) return "";
  if (type === "weekly") return `Week ${number}`;
  if (type === "fortnightly") return `Fortnight ${number}`;
  if (type === "monthly") return new Date(2000, number - 1, 1).toLocaleDateString(undefined, { month: "long" });
  if (type === "bi_monthly") {
    const start = (number - 1) * 2;
    const a = new Date(2000, start, 1).toLocaleDateString(undefined, { month: "short" });
    const b = new Date(2000, start + 1, 1).toLocaleDateString(undefined, { month: "short" });
    return `${a}–${b}`;
  }
  if (type === "quarterly") return `Q${number}`;
  return String(number);
}

function taskHeading(name, bankAccountName, payPeriodType, payPeriodNumber) {
  const parts = [name];
  if (bankAccountName) parts.push(bankAccountName);
  const periodLabel = payPeriodLabel(payPeriodType, payPeriodNumber);
  if (periodLabel) parts.push(periodLabel);
  return parts.join(" \u2014 ");
}

function taskDisplayHeading(task) {
  const taskName = task.source_template_name
    ? `${task.source_template_name} - ${task.name}`
    : task.name;
  return taskHeading(taskName, task.bank_account_name, task.pay_period_type, task.pay_period_number);
}

function taskClientLabel(task) {
  if (task?.task_type === BUILTIN_LEARNING_TASK_TYPE && String(task?.client_id || "").startsWith(UNASSIGNED_CLIENT_ID)) return BUILTIN_LEARNING_TASK_TYPE;
  return task?.client_name || "";
}

function exportTaskText(row) {
  return row.template_name ? `${row.template_name} - ${row.task}` : row.task;
}

function ExportTaskCell({ row, child = false }) {
  const taskText = taskHeading(row.task, row.bank_account, row.pay_period_type, row.pay_period_number);
  return (
    <div style={{ minWidth: 0, paddingLeft: child ? 24 : 0 }}>
      {row.template_name && (
        <div style={{ fontWeight: 600, color: "var(--ink)", lineHeight: 1.25 }}>{row.template_name}</div>
      )}
      <div style={{ color: row.template_name || child ? "var(--ink-soft)" : "var(--ink)", lineHeight: 1.25, marginTop: row.template_name ? 2 : 0 }}>
        {taskText}
      </div>
    </div>
  );
}

function taskPeriodContext(task) {
  const type = task.period_type || (!task.period_type ? task.pay_period_type : null);
  const year = task.period_year;
  const number = task.period_number || (!task.period_number ? task.pay_period_number : null);

  if (!type) {
    return (task.period_types || []).length > 0 ? "Period: Select later" : "";
  }
  if (type === "year") return year ? String(year) : "Period: Select later";
  if (type === "weekly") {
    if (isBookkeepingWork(task) && task.period_start && number) {
      const monthDate = new Date(`${task.period_start.slice(0, 7)}-01T00:00:00`);
      const monthLabel = Number.isNaN(monthDate.getTime()) ? task.period_start.slice(0, 7) : monthDate.toLocaleDateString(undefined, { month: "short", year: "numeric" });
      return `${monthLabel} · Week ${number}`;
    }
    return year && number ? `${year} · W${number}` : (number ? `W${number}` : "Period: Select later");
  }
  if (type === "fortnightly") return year && number ? `${year} · F${number}` : (number ? `F${number}` : "Period: Select later");
  if (type === "monthly") {
    const label = number ? new Date(2000, number - 1, 1).toLocaleDateString(undefined, { month: "short" }) : "";
    return year && label ? `${year} · ${label}` : (label || "Period: Select later");
  }
  if (type === "bi_monthly") {
    if (!number) return "Period: Select later";
    const start = (number - 1) * 2;
    const a = new Date(2000, start, 1).toLocaleDateString(undefined, { month: "short" });
    const b = new Date(2000, start + 1, 1).toLocaleDateString(undefined, { month: "short" });
    return year ? `${year} · ${a}–${b}` : `${a}–${b}`;
  }
  if (type === "quarterly") return year && number ? `${year} · Q${number}` : (number ? `Q${number}` : "Period: Select later");
  if (type === "daily" && task.period_start) {
    const d = new Date(`${task.period_start}T00:00:00`);
    if (!Number.isNaN(d.getTime())) {
      const y = d.getFullYear();
      const dayMonth = d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
      return `${y} · ${dayMonth}`;
    }
  }
  if (type === "custom" && task.period_start && task.period_end) {
    const start = new Date(`${task.period_start}T00:00:00`);
    const end = new Date(`${task.period_end}T00:00:00`);
    if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())) {
      const sy = start.getFullYear();
      const ey = end.getFullYear();
      const startLabel = start.toLocaleDateString(undefined, { day: "numeric", month: "short" });
      const endLabel = end.toLocaleDateString(undefined, { day: "numeric", month: "short" });
      return sy === ey ? `${sy} · ${startLabel}–${endLabel}` : `${startLabel} ${sy}–${endLabel} ${ey}`;
    }
  }
  return "Period: Select later";
}

function SearchableSelect({ options, value, onChange, placeholder, getLabel, getSecondary, viewportAware = false, allowClear = false, clearLabel = "All" }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState(null);
  const containerRef = useRef(null);
  const inputRef = useRef(null);
  const portalRef = useRef(null);
  const selected = options.find((o) => o.id === value);

  useEffect(() => {
    function handleClickOutside(e) {
      const insideField = containerRef.current && containerRef.current.contains(e.target);
      const insidePortal = portalRef.current && portalRef.current.contains(e.target);
      if (!insideField && !insidePortal) setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useLayoutEffect(() => {
    if (!open || !viewportAware) return;
    function updateMenuPosition() {
      const anchor = inputRef.current || containerRef.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0;
      const viewportWidth = window.innerWidth || document.documentElement.clientWidth || 0;
      const gutter = 8;
      const gap = 4;
      const preferredHeight = 260;
      const availableBelow = Math.max(0, viewportHeight - rect.bottom - gutter);
      const availableAbove = Math.max(0, rect.top - gutter);
      const openUpwards = availableBelow < 180 && availableAbove > availableBelow;
      const available = openUpwards ? availableAbove : availableBelow;
      const maxHeight = Math.max(100, Math.min(preferredHeight, available - gap));
      const width = Math.min(Math.max(rect.width, 180), Math.max(180, viewportWidth - gutter * 2));
      const left = Math.min(Math.max(gutter, rect.left), Math.max(gutter, viewportWidth - width - gutter));
      const top = openUpwards
        ? Math.max(gutter, rect.top - maxHeight - gap)
        : Math.min(rect.bottom + gap, Math.max(gutter, viewportHeight - maxHeight - gutter));
      setMenuStyle({ position: "fixed", top, left, width, maxHeight, zIndex: 9999 });
    }
    updateMenuPosition();
    window.addEventListener("resize", updateMenuPosition);
    window.addEventListener("scroll", updateMenuPosition, true);
    return () => {
      window.removeEventListener("resize", updateMenuPosition);
      window.removeEventListener("scroll", updateMenuPosition, true);
    };
  }, [open, viewportAware]);

  const filtered = query.trim()
    ? options.filter((o) => {
        const q = query.trim().toLowerCase();
        const primary = (getLabel(o) || "").toLowerCase();
        const secondary = getSecondary ? String(getSecondary(o) || "").toLowerCase() : "";
        return primary.includes(q) || secondary.includes(q);
      })
    : options;

  const menuContents = (
    <>
      {allowClear && (
        <div
          className="cb-searchable-item"
          onMouseDown={(e) => { e.preventDefault(); onChange(""); setOpen(false); setQuery(""); }}
          style={{ fontWeight: value ? 500 : 650 }}
        >
          {clearLabel}
        </div>
      )}
      {filtered.length === 0 && <div className="cb-searchable-empty">No matches</div>}
      {filtered.map((o) => (
        <div
          key={o.id}
          className="cb-searchable-item"
          onMouseDown={(e) => { e.preventDefault(); onChange(o.id); setOpen(false); setQuery(""); }}
        >
          {getLabel(o)}
          {getSecondary && getSecondary(o) && <span className="cb-searchable-secondary">{getSecondary(o)}</span>}
        </div>
      ))}
    </>
  );

  return (
    <div ref={containerRef} className="cb-searchable-wrap" style={{ position: "relative" }}>
      <input spellCheck={false} lang="en"
        ref={inputRef}
        className="cb-input"
        placeholder={placeholder}
        value={open ? query : (selected ? getLabel(selected) : "")}
        onFocus={() => { setOpen(true); setQuery(""); }}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onKeyDown={(e) => { if (e.key === "Escape") { e.target.blur(); setOpen(false); } }}
      />
      {open && !viewportAware && <div className="cb-searchable-list">{menuContents}</div>}
      {open && viewportAware && menuStyle && createPortal(
        <div
          ref={portalRef}
          style={{
            ...menuStyle,
            background: "#FFFFFF",
            color: "#17201A",
            border: "1px solid #D7DDD7",
            borderRadius: 10,
            boxShadow: "0 12px 28px rgba(18, 28, 45, .16)",
            overflow: "hidden",
            boxSizing: "border-box",
            fontFamily: "inherit",
          }}
        >
          <div role="listbox" style={{ width: "100%", maxHeight: menuStyle.maxHeight, overflowY: "auto", overflowX: "hidden", background: "#FFFFFF", padding: 6, boxSizing: "border-box", scrollbarGutter: "stable" }}>
            {allowClear && (
              <div
                role="option"
                aria-selected={!value}
                onMouseDown={(e) => { e.preventDefault(); onChange(""); setOpen(false); setQuery(""); }}
                onMouseEnter={(e) => { e.currentTarget.style.background = "#F3F6F3"; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = !value ? "#EEF5F0" : "#FFFFFF"; }}
                style={{ display: "block", minHeight: 34, padding: "8px 10px", borderRadius: 7, background: !value ? "#EEF5F0" : "#FFFFFF", color: "#17201A", fontSize: 13, lineHeight: "18px", whiteSpace: "normal", overflowWrap: "anywhere", cursor: "pointer", boxSizing: "border-box", fontWeight: !value ? 650 : 500 }}
              >
                {clearLabel}
              </div>
            )}
            {filtered.length === 0 && <div style={{ padding: "9px 10px", fontSize: 13, color: "#6B746E" }}>No matches</div>}
            {filtered.map((o) => (
              <div
                key={o.id}
                role="option"
                aria-selected={o.id === value}
                onMouseDown={(e) => { e.preventDefault(); onChange(o.id); setOpen(false); setQuery(""); }}
                onMouseEnter={(e) => { e.currentTarget.style.background = "#F3F6F3"; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = o.id === value ? "#EEF5F0" : "#FFFFFF"; }}
                style={{ display: "block", minHeight: 34, padding: "8px 10px", borderRadius: 7, background: o.id === value ? "#EEF5F0" : "#FFFFFF", color: "#17201A", fontSize: 13, lineHeight: "18px", whiteSpace: "normal", overflowWrap: "anywhere", cursor: "pointer", boxSizing: "border-box" }}
              >
                <div style={{ fontWeight: o.id === value ? 650 : 500 }}>{getLabel(o)}</div>
                {getSecondary && getSecondary(o) && <div style={{ marginTop: 2, fontSize: 11.5, color: "#6B746E" }}>{getSecondary(o)}</div>}
              </div>
            ))}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

function TaskTypePeriodSettings({ taskType, onSave }) {
  const [open, setOpen] = useState(false);
  const [types, setTypes] = useState(taskType.period_types || []);
  const [required, setRequired] = useState(!!taskType.period_required);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { setTypes(taskType.period_types || []); setRequired(!!taskType.period_required); }, [taskType.period_types, taskType.period_required]);
  async function save() {
    setSaving(true); setError("");
    try { await onSave(taskType.id, types, required && types.length > 0); setOpen(false); }
    catch (err) { setError(err.message); }
    finally { setSaving(false); }
  }
  return <div className="cb-settings-period" style={{ position: "relative" }}>
    <button type="button" className="cb-btn cb-btn-sm" onClick={() => setOpen((v) => !v)}>Period settings</button>
    {open && <div className="cb-settings-period-panel" style={{ position: "absolute", zIndex: 30, right: 0, top: "100%", width: 265, padding: 12, border: "1px solid var(--border)", borderRadius: 9, background: "var(--surface, white)", boxShadow: "0 6px 20px #0002" }}>
      <div className="cb-label" style={{ marginBottom: 8 }}>Work period types</div>
      <WorkPeriodTypePicker value={types} onChange={(v) => { setTypes(v); if (!v.length) setRequired(false); }} open={pickerOpen} onOpenChange={setPickerOpen} />
      <label className="cb-tmpl-task-option-checkbox" style={{ marginTop: 10, display: "flex", gap: 7 }}><input type="checkbox" checked={required} disabled={!types.length} onChange={(e) => setRequired(e.target.checked)} />Require period on completion</label>
      {error && <div className="cb-error">{error}</div>}
      <div style={{ display: "flex", gap: 6, marginTop: 10 }}><button type="button" className="cb-btn cb-btn-sm cb-btn-primary" disabled={saving} onClick={save}>Save</button><button type="button" className="cb-btn cb-btn-sm" onClick={() => setOpen(false)}>Cancel</button></div>
    </div>}
  </div>;
}

// Reuse the active application's timer state; never calculate or store a second timer.
function KarbonMappedTaskControls({ mappedTask, liveTask, now, onAction, disabled }) {
  if (!liveTask || !["todo", "paused", "running"].includes(liveTask.status) || liveTask.status !== mappedTask.status) return <div className="cb-hint">Task state changed. Reopen the work item to refresh.</div>;
  return <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", margin: "4px 0 8px" }}>
    <span className="cb-mono">{formatHMS(elapsedSeconds(liveTask, now))}</span>
    {(liveTask.status === "todo" || liveTask.status === "paused") && <button type="button" className="cb-btn cb-btn-sm cb-btn-primary" disabled={disabled} onClick={e => onAction(e, liveTask.id, liveTask.status === "paused" ? "resume" : "start")}>{liveTask.status === "paused" ? "Resume" : "Start"}</button>}
    {liveTask.status === "running" && <button type="button" className="cb-btn cb-btn-sm cb-btn-ghost" disabled={disabled} onClick={e => onAction(e, liveTask.id, "pause")}>Pause</button>}
    {(liveTask.status === "running" || liveTask.status === "paused") && <button type="button" className="cb-btn cb-btn-sm cb-btn-primary" disabled={disabled} onClick={e => onAction(e, liveTask.id, "complete")}>Complete</button>}
  </div>;
}

function NewTaskModal({ clients, templates, members, bankAccounts, roles, taskTypes, currentUser, onClose, onCreate, onAddClient, recoveringForgottenTime = false, recoveryAllocationOnly = false, karbonPreview = null, onKarbonExisting = null, karbonLiveTasks = [], karbonNow = 0, onKarbonTaskAction = null, onKarbonSetup = null, karbonPlanning = false, karbonPlanLabel = "", karbonBatchProgress = null, onKarbonSkip = null, initialPlanForLater = false, plannerContext = null }) {
  const [planForLater, setPlanForLater] = useState(initialPlanForLater);
  const directPlan = !!plannerContext && !karbonPreview && !recoveringForgottenTime && !recoveryAllocationOnly;
  const canPlanForLater = !karbonPreview && !recoveringForgottenTime && !recoveryAllocationOnly;
  const karbonWritable = karbonPreview?.writable === true;
  const karbonPolicy = karbonPreview?.templatePolicy;
  const mandatoryTemplate = karbonPolicy?.mode === "mandatory";
  const mappedMode = mandatoryTemplate || karbonPolicy?.mode === "suggested";
  const mappedTemplateIds = karbonPolicy?.template_ids || (karbonPolicy?.template_id ? [karbonPolicy.template_id] : []);
  const templateChoices = mappedMode ? templates.filter(t => mappedTemplateIds.includes(t.id)) : templates;
  const mappingAvailable = !mappedMode || (mappedTemplateIds.length > 0 && templateChoices.length === mappedTemplateIds.length);
  const karbonCanCreate = karbonWritable && karbonPolicy?.mode !== "blocked" && mappingAvailable;
  const [clientMode, setClientMode] = useState(clients.length ? "existing" : "new");
  const [clientId, setClientId] = useState(karbonPreview?.clientId || "");
  const [newClientName, setNewClientName] = useState("");
  const [newClientCode, setNewClientCode] = useState("");

  const [taskMode, setTaskMode] = useState(karbonPreview ? (karbonPolicy && templates.length ? "template" : "custom") : templates.length ? "template" : "custom");
  const [templateId, setTemplateId] = useState(mappedTemplateIds.length === 1 ? mappedTemplateIds[0] : "");
  const [selectedTaskIds, setSelectedTaskIds] = useState([]);
  const [bankAccountByTaskId, setBankAccountByTaskId] = useState({});
  const [roleByTaskId, setRoleByTaskId] = useState({});
  const [taskTypeByTaskId, setTaskTypeByTaskId] = useState({});
  const [helpedMemberByTaskId, setHelpedMemberByTaskId] = useState({});
  const [periodByTaskId, setPeriodByTaskId] = useState({});
  const [taskSearchQuery, setTaskSearchQuery] = useState("");

  const [customName, setCustomName] = useState(karbonPreview?.title || "");
  const [role, setRole] = useState("");
  const [taskType, setTaskType] = useState("");
  const [helpedMemberId, setHelpedMemberId] = useState("");
  const [customPeriod, setCustomPeriod] = useState({ type: "", year: String(new Date().getFullYear()), number: "", start: "", end: "" });
  const customTaskType = taskTypes.find((t) => t.name === taskType);
  const customPeriodTypes = customTaskType?.is_billable ? (customTaskType.period_types || []) : [];

  const [ownerId, setOwnerId] = useState(plannerContext?.ownerId || currentUser.id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const plannedDate=plannerContext?.day||'';
  const [plannedTime,setPlannedTime]=useState(Number.isInteger(plannerContext?.minute)?clockLabel(plannerContext.minute):'');
  const [plannedEstimate,setPlannedEstimate]=useState({hours:"",minutes:""});
  const [plannedReminder,setPlannedReminder]=useState(false);

  const selectedTemplate = templateChoices.find((t) => t.id === templateId) || null;
  const clientAccounts = clientMode === "existing" ? bankAccounts.filter((a) => a.client_id === clientId) : [];

  useEffect(() => {
    if (clientMode !== "new") return;
    setSelectedTaskIds((prev) =>
      prev.filter((id) => {
        const t = selectedTemplate && selectedTemplate.tasks.find((x) => x.id === id);
        return !(t && t.requires_bank_account);
      })
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientMode]);

  function pickTemplate(id) {
    setTemplateId(id);
    setSelectedTaskIds([]);
    setBankAccountByTaskId({});
    setRoleByTaskId({});
    setTaskTypeByTaskId({});
    setHelpedMemberByTaskId({});
    setPeriodByTaskId({});
    setTaskSearchQuery("");
  }

  function toggleTaskId(id) {
    setSelectedTaskIds((prev) => {
      if (prev.includes(id)) {
        setBankAccountByTaskId((m) => { const next = { ...m }; delete next[id]; return next; });
        setRoleByTaskId((m) => { const next = { ...m }; delete next[id]; return next; });
        setTaskTypeByTaskId((m) => { const next = { ...m }; delete next[id]; return next; });
        setHelpedMemberByTaskId((m) => { const next = { ...m }; delete next[id]; return next; });
        setPeriodByTaskId((m) => { const next = { ...m }; delete next[id]; return next; });
        return prev.filter((x) => x !== id);
      }
      // Pre-fill from the template task's own values, still changeable below
      const t = selectedTemplate && selectedTemplate.tasks.find((x) => x.id === id);
      setRoleByTaskId((m) => ({ ...m, [id]: t ? t.role || "" : "" }));
      setTaskTypeByTaskId((m) => ({ ...m, [id]: t ? t.task_type || "" : "" }));
      return [...prev, id];
    });
  }

  async function handleSubmit(e, startImmediately = false) {
    e.preventDefault();
    if (karbonPreview && !karbonCanCreate) return;
    const multiplePlan = taskMode === "template" && selectedTaskIds.length !== 1;
    const chosenOwner=members.find(m=>m.id===ownerId)||currentUser;
    const planToday=directPlan?userLocalClock(new Date(),chosenOwner.timezone_name||"UTC").dayKey:null;
    const plannedMinute=directPlan&&!multiplePlan?parseClock(plannedTime):null;
    const plannedDuration=directPlan&&!multiplePlan?durationFromParts(plannedEstimate):null;
    if(directPlan&&(!plannedDate||plannedDate<planToday||plannedDate>'2100-12-31'||(!multiplePlan&&plannedTime&&plannedMinute===null)||(plannedDuration!==null&&(!Number.isInteger(plannedDuration)||plannedDuration<1||plannedDuration>1440))||(plannedMinute!==null&&plannedDuration!==null&&plannedMinute+plannedDuration>1440))){
      setError("Select a valid planned date, start time and optional estimate within one day.");return;
    }
    if ((mandatoryTemplate && taskMode !== "template") || (mappedMode && taskMode === "template" && !mappedTemplateIds.includes(templateId))) {
      setError("Choose one of the mapped templates for this Karbon work type."); return;
    }
    if (karbonWritable && (clientMode !== "existing" || clientId !== karbonPreview.clientId || ownerId !== currentUser.id)) {
      setError("Use the verified existing client and your own account for this pilot."); return;
    }
    if(directPlan&&ownerId===currentUser.id&&ownerId===plannerContext?.ownerId&&meetingConflict(plannerContext.calendarBusy,plannedMinute,plannedDuration)&&!window.confirm(MEETING_CONFLICT_MESSAGE))return;
    setError("");
    let cId = clientId, cName = "";
    try {
      setBusy(true);
      if (clientMode === "new") {
        if (!newClientName.trim()) { setError("Enter a client name"); setBusy(false); return; }
        if (!newClientCode.trim()) { setError("Client code is required"); setBusy(false); return; }
        const c = await onAddClient(newClientName, newClientCode);
        cId = c.id; cName = c.name;
      } else {
        const c = clients.find((c) => c.id === clientId);
        if (!c) { setError("Select a client"); setBusy(false); return; }
        cName = c.name;
      }

      let payloads = [];
      if (taskMode === "template") {
        if (!selectedTemplate || selectedTaskIds.length === 0) {
          setError("Select at least one task from the template");
          setBusy(false);
          return;
        }
        const chosenTasks = selectedTemplate.tasks.filter((t) => selectedTaskIds.includes(t.id));
        for (const t of chosenTasks) {
          if (t.requires_bank_account && !bankAccountByTaskId[t.id]) {
            setError(`Select a bank account for "${t.name}"`);
            setBusy(false);
            return;
          }
          if (!roleByTaskId[t.id]) {
            setError(`Select a role for "${t.name}"`);
            setBusy(false);
            return;
          }
          if (!taskTypeByTaskId[t.id]) {
            setError(`Select a task type for "${t.name}"`);
            setBusy(false);
            return;
          }
          if (taskTypeByTaskId[t.id] === BUILTIN_HELPING_TASK_TYPE && !helpedMemberByTaskId[t.id]) {
            setError(`Select who was helped/trained for "${t.name}"`);
            setBusy(false);
            return;
          }
        }
        payloads = chosenTasks.map((t) => {
          const account = t.requires_bank_account ? bankAccounts.find((a) => a.id === bankAccountByTaskId[t.id]) : null;
          return {
            client_id: cId, client_name: cName, name: t.name,
            role: roleByTaskId[t.id], task_type: taskTypeByTaskId[t.id], owner_id: ownerId,
            helped_member_id: taskTypeByTaskId[t.id] === BUILTIN_HELPING_TASK_TYPE ? helpedMemberByTaskId[t.id] : null,
            bank_account_id: account ? account.id : null,
            bank_account_name: account ? account.name : "",
            tracks_number_label: t.tracks_number_label || "",
            needs_pay_period: false,
            period_types: t.period_types || [],
            period_required: !!t.period_required,
            period_type: periodByTaskId[t.id]?.type || null,
            period_year: periodByTaskId[t.id]?.year ? parseInt(periodByTaskId[t.id].year, 10) : null,
            period_number: periodByTaskId[t.id]?.number ? parseInt(periodByTaskId[t.id].number, 10) : null,
            period_start: periodByTaskId[t.id]?.start || null,
            period_end: periodByTaskId[t.id]?.end || null,
            source_template_task_id: t.id,
            source_template_name: selectedTemplate.name,
            source_template_field: selectedTemplate.field,
            source_template_category: selectedTemplate.category || null,
          };
        });
      } else {
        const name = customName.trim();
        if (!name) { setBusy(false); return; }
        if (!role) {
          setError("Select a role");
          setBusy(false);
          return;
        }
        if (!taskType) {
          setError("Select a task type");
          setBusy(false);
          return;
        }
        if (taskType === BUILTIN_HELPING_TASK_TYPE && !helpedMemberId) {
          setError("Select who was helped/trained");
          setBusy(false);
          return;
        }
        payloads = [{ client_id: cId, client_name: cName, name, role, task_type: taskType, owner_id: ownerId, helped_member_id: taskType === BUILTIN_HELPING_TASK_TYPE ? helpedMemberId : null,
          period_type: customPeriodTypes.includes(customPeriod.type) ? customPeriod.type : null,
          period_year: customPeriodTypes.includes(customPeriod.type) && customPeriod.year ? Number(customPeriod.year) : null,
          period_number: customPeriodTypes.includes(customPeriod.type) && customPeriod.number ? Number(customPeriod.number) : null,
          period_start: customPeriodTypes.includes(customPeriod.type) ? customPeriod.start || null : null,
          period_end: customPeriodTypes.includes(customPeriod.type) ? customPeriod.end || null : null,
        }];
      }

      if (directPlan) payloads = payloads.map(p=>({...p,plan_for_later:false,execution_date:plannedDate,planned_start_minute:plannedMinute,estimated_minutes:plannedDuration,planned_reminder_enabled:ownerId===currentUser.id&&plannedMinute!==null&&plannedReminder}));
      else if (canPlanForLater) payloads = payloads.map(p => ({ ...p, plan_for_later: planForLater && !startImmediately }));
      await onCreate(payloads, directPlan?false:startImmediately);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="cb-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cb-modal" data-tour="new-task-modal" style={karbonPlanning ? {width:"min(560px, calc(100vw - 32px))",maxWidth:560} : undefined}>
        <div className="cb-modal-head">
          <div className="cb-modal-title">{directPlan ? "New planned task" : karbonPlanning ? "Plan Karbon work" : karbonPreview ? (karbonWritable ? "New task — Karbon" : "New task — Karbon preview") : recoveryAllocationOnly ? "New task for recovered time" : recoveringForgottenTime ? "New task for forgotten time" : "New task"}{directPlan&&plannedDate&&<div className="ww-planned-date-label">{new Intl.DateTimeFormat("en-GB",{weekday:"long",day:"numeric",month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(plannedDate+"T12:00:00Z"))}</div>}</div>
          <button className="cb-icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="cb-modal-body">
            {karbonPlanning && karbonBatchProgress && <><div className="kw-plan-progress"><strong>Work item {karbonBatchProgress.index} of {karbonBatchProgress.total}</strong><span>{karbonPlanLabel}</span></div>{karbonBatchProgress.total>1&&<progress className="kw-plan-progress-bar" value={karbonBatchProgress.index} max={karbonBatchProgress.total}/>}</>}
            {karbonPreview && <div className={karbonPlanning?"cb-field kw-plan-summary":"cb-field"}>{karbonPlanning&&<small>{karbonBatchProgress?.clientName || clients.find(c=>c.id===karbonPreview.clientId)?.name}</small>}<strong>{karbonPlanning?karbonPreview.title:`Karbon work item: ${karbonPreview.title}`}</strong>{karbonPlanning&&<small>{karbonBatchProgress?.status}{karbonBatchProgress?.deadline?` · Deadline: ${karbonBatchProgress.deadline}`:""}</small>}<div>{karbonPlanning ? `Client linked. No timer will start.` : karbonWritable ? "Verified client. Use an existing task or select another subtask. Tasks can only be assigned to you." : (karbonPreview.setupAllowed && karbonPreview.clientMatch === "not_found" ? "Client setup is required before task creation." : "Preview only. No task or timer can be created.")} {!karbonWritable && (karbonPreview.clientId ? "Client code matched." : "No verified client match.")}</div>
              {karbonPolicy?.work_type && <div className="cb-hint">Karbon work type: {karbonPolicy.work_type}</div>}
              {mandatoryTemplate && <div className="cb-hint">Choose one mapped template for this work type. Custom tasks are not permitted.</div>}
              {karbonPolicy?.mode === "suggested" && <div className="cb-hint">Choose one of the suggested templates or Custom.</div>}
              {karbonPolicy?.mode === "unmapped" && <div className="cb-hint">No template mapping is configured for this work type. Select a template or Custom.</div>}
              {karbonPolicy?.mode === "blocked" && <div className="cb-error">{karbonPolicy.reason}</div>}
              {mappedMode && !mappingAvailable && <div className="cb-error">A mapped template is unavailable. Refresh ClockBook or ask an administrator.</div>}
              {karbonPreview.setupAllowed && !karbonPreview.clientId && karbonPreview.clientMatch === "not_found" && <div className="cb-field" style={{marginTop: 8}}>
                <div className="cb-hint">No matching ClockBook client. Review and add the client before creating tasks.</div>
                <div>{karbonPreview.clientName} ({karbonPreview.clientCode})</div>
                <button type="button" className="cb-btn cb-btn-primary" onClick={() => onKarbonSetup?.("client")}>Set up client</button>
              </div>}
              {karbonPreview.mappingBlocked && <div className="cb-error">A previous mapping has changed or is unavailable. Review it in ClockBook; no duplicate will be created.</div>}
              {!!karbonPreview.mappedTasks?.some(t => t.status !== "submitted") && <div style={{ marginTop: 8 }}><strong>Existing ClockBook tasks</strong>{karbonPreview.mappedTasks.filter(t => t.status !== "submitted").map(t => <div key={t.id} style={{ marginTop: 6 }}><div>{t.name} ({t.status})</div>{karbonWritable && onKarbonTaskAction && <KarbonMappedTaskControls mappedTask={t} liveTask={karbonLiveTasks.find(task => task.id === t.id)} now={karbonNow} onAction={onKarbonTaskAction} disabled={busy} />}</div>)}<button type="button" className="cb-btn cb-btn-ghost" onClick={onKarbonExisting}>Open dashboard</button></div>}
              {!!karbonPreview.mappedTasks?.some(t => t.status === "submitted") && <details style={{ marginTop: 8 }}><summary>Submitted task history ({karbonPreview.mappedTasks.filter(t => t.status === "submitted").length})</summary>{karbonPreview.mappedTasks.filter(t => t.status === "submitted").map(t => <div key={t.id}>{t.name} (submitted)</div>)}<div className="cb-hint">Submitted tasks remain unchanged. You may create a new task for the same work item if no matching unfinished task exists.</div></details>}
            </div>}
            {!karbonPlanning && <div className="cb-field" data-tour="new-task-client">
              <label className="cb-label">Client</label>
              {clients.length > 0 && (
                <div className="cb-tabs" style={{ marginBottom: 8, width: "fit-content" }}>
                  <button type="button" className={`cb-tab ${clientMode === "existing" ? "active" : ""}`} onClick={() => setClientMode("existing")}>Existing</button>
                  <button type="button" className={`cb-tab ${clientMode === "new" ? "active" : ""}`} disabled={karbonWritable} onClick={() => setClientMode("new")}>New</button>
                </div>
              )}
              {clientMode === "existing" ? (
                <SearchableSelect
                  options={karbonWritable ? clients.filter(c => c.id === karbonPreview.clientId) : clients} value={clientId} onChange={setClientId}
                  placeholder="Search clients..." getLabel={(c) => c.name} getSecondary={(c) => c.code || ""}
                />
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 160px", gap: 8 }}>
                  <input spellCheck={false} lang="en" className="cb-input" placeholder="Client name" value={newClientName} onChange={(e) => setNewClientName(e.target.value)} autoFocus />
                  <input spellCheck={false} lang="en" className="cb-input" placeholder="Client code" value={newClientCode} onChange={(e) => setNewClientCode(e.target.value)} required />
                </div>
              )}
            </div>}

            <div className="cb-field">
              <label className="cb-label">Task</label>
              {templates.length > 0 && (
                <div className="cb-tabs" style={{ marginBottom: 8, width: "fit-content" }}>
                  <button type="button" className={`cb-tab ${taskMode === "template" ? "active" : ""}`} onClick={() => setTaskMode("template")}>From template</button>
                  <button type="button" className={`cb-tab ${taskMode === "custom" ? "active" : ""}`} disabled={mandatoryTemplate} onClick={() => { if (!mandatoryTemplate) setTaskMode("custom"); }}>Custom</button>
                </div>
              )}

              {taskMode === "template" ? (
                <>
                  <div style={{ marginBottom: 10 }}>
                    <SearchableSelect
                      options={templateChoices} value={templateId} onChange={id => { if (!mappedMode || mappedTemplateIds.includes(id)) pickTemplate(id); }}
                      placeholder="Search templates..." getLabel={(t) => t.name} getSecondary={(t) => t.field}
                    />
                  </div>
                  {selectedTemplate && (
                    <div className="cb-checklist">
                      {selectedTemplate.tasks.length === 0 && (
                        <div className="cb-hint" style={{ padding: 10 }}>This template has no tasks yet.</div>
                      )}
                      {selectedTemplate.tasks.length > 5 && (
                        <input spellCheck={false} lang="en"
                          className="cb-input" placeholder="Search tasks in this template..."
                          value={taskSearchQuery} onChange={(e) => setTaskSearchQuery(e.target.value)}
                          style={{ margin: 8, width: "calc(100% - 16px)" }}
                        />
                      )}
                      {selectedTemplate.tasks.length > 0
                        && selectedTemplate.tasks.filter((t) => t.name.toLowerCase().includes(taskSearchQuery.toLowerCase())).length === 0 && (
                        <div className="cb-hint" style={{ padding: 10 }}>No tasks match "{taskSearchQuery}".</div>
                      )}
                      {selectedTemplate.tasks.filter((t) => t.name.toLowerCase().includes(taskSearchQuery.toLowerCase())).map((t) => {
                        const checked = selectedTaskIds.includes(t.id);
                        const disabledForNewClient = t.requires_bank_account && clientMode === "new";
                        return (
                          <div className="cb-checklist-item" key={t.id}>
                            <input
                              type="checkbox"
                              className="cb-checkbox"
                              checked={checked}
                              disabled={disabledForNewClient}
                              onChange={() => toggleTaskId(t.id)}
                            />
                            <div style={{ flex: 1 }}>
                              <div className="cb-checklist-name">{t.name}</div>
                              <div className="cb-checklist-meta">
                                {t.role || "no role"}{t.task_type ? ` \u00b7 ${t.task_type}` : ""}
                                {t.requires_bank_account ? " \u00b7 needs a bank account" : ""}
                                {t.needs_pay_period && !(t.period_types || []).length ? " \u00b7 pay period at completion" : ""}
                                {(t.period_types || []).length ? " \u00b7 period at completion" : ""}
                                {t.tracks_number_label ? ` \u00b7 tracks ${t.tracks_number_label.toLowerCase()}` : ""}
                              </div>
                              {checked && !disabledForNewClient && (
                                <div className="cb-field-row" style={{ marginTop: 6 }}>
                                  <select
                                    className="cb-select"
                                    value={roleByTaskId[t.id] || ""}
                                    onChange={(e) => setRoleByTaskId((prev) => ({ ...prev, [t.id]: e.target.value }))}
                                  >
                                    <option value="">Select a role</option>
                                    {roles.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
                                  </select>
                                  <select
                                    className="cb-select"
                                    value={taskTypeByTaskId[t.id] || ""}
                                    onChange={(e) => {
                                      const value = e.target.value;
                                      setTaskTypeByTaskId((prev) => ({ ...prev, [t.id]: value }));
                                      if (value !== BUILTIN_HELPING_TASK_TYPE) setHelpedMemberByTaskId((prev) => ({ ...prev, [t.id]: "" }));
                                    }}
                                  >
                                    <option value="">Select a task type</option>
                                    {taskTypes.map((tt) => <option key={tt.id} value={tt.name}>{tt.name}</option>)}
                                  </select>
                                </div>
                              )}
                              {checked && !disabledForNewClient && taskTypeByTaskId[t.id] === BUILTIN_HELPING_TASK_TYPE && (
                                <div className="cb-field" style={{ marginTop: 6 }}>
                                  <label className="cb-label">Helped / trained person <span style={{ color: "#C53B3B" }}>*</span></label>
                                  <select
                                    className="cb-select"
                                    value={helpedMemberByTaskId[t.id] || ""}
                                    onChange={(e) => setHelpedMemberByTaskId((prev) => ({ ...prev, [t.id]: e.target.value }))}
                                  >
                                    <option value="">Select a person</option>
                                    {members.filter((m) => m.id !== ownerId).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                                  </select>
                                </div>
                              )}
                              {checked && t.requires_bank_account && !disabledForNewClient && (
                                <>
                                <select
                                  className="cb-select"
                                  style={{ marginTop: 6 }}
                                  value={bankAccountByTaskId[t.id] || ""}
                                  onChange={(e) => setBankAccountByTaskId((prev) => ({ ...prev, [t.id]: e.target.value }))}
                                >
                                  <option value="">Select a bank account</option>
                                  {clientAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                                </select>
                                {karbonPreview?.setupAllowed && karbonWritable && <div style={{marginTop: 6}}>
                                  {clientAccounts.length === 0 && <div className="cb-hint">A bank account must be set up before you can create this task.</div>}
                                  <button type="button" className="cb-btn cb-btn-sm" onClick={() => onKarbonSetup?.("bank")}>{clientAccounts.length === 0 ? "Set up bank accounts" : "Add another bank account"}</button>
                                </div>}
                                </>
                              )}
                              {checked && !disabledForNewClient && (t.needs_pay_period || (t.period_types || []).length > 0) && (() => {
                                const configured = (t.period_types || []).length > 0 ? (t.period_types || []) : (t.needs_pay_period ? ["weekly", "fortnightly", "monthly"] : []);
                                const period = periodByTaskId[t.id] || { type: "", year: String(new Date().getFullYear()), number: "", start: "", end: "" };
                                const updatePeriod = (patch) => setPeriodByTaskId((prev) => ({ ...prev, [t.id]: { ...period, ...patch } }));
                                return (
                                  <div style={{ marginTop: 8 }}>
                                    <div className="cb-hint" style={{ marginBottom: 4 }}>Period (optional now, required when completing)</div>
                                    <div className="cb-field-row">
                                      <select className="cb-select" value={period.type} onChange={(e) => updatePeriod({ type: e.target.value, number: "", start: "", end: "" })}>
                                        <option value="">Select later</option>
                                        {configured.map((type) => {
                                          const option = PERIOD_TYPE_OPTIONS.find((o) => o.value === type);
                                          return <option key={type} value={type}>{option ? option.label : type}</option>;
                                        })}
                                      </select>
                                      {period.type === "weekly" && isBookkeepingWork(t, selectedTemplate) ? (
                                        <input
                                          type="month" className="cb-input" style={{ width: 160 }} value={monthInputValue(period)}
                                          onChange={(e) => {
                                            const month = e.target.value;
                                            updatePeriod({ year: month ? month.slice(0, 4) : "", start: month ? `${month}-01` : "", number: "" });
                                          }}
                                          aria-label="Bookkeeping month"
                                        />
                                      ) : period.type && period.type !== "daily" && period.type !== "custom" && (
                                        <input type="number" min="2000" max="2100" className="cb-input" style={{ width: 110 }} value={period.year || ""} onChange={(e) => updatePeriod({ year: e.target.value })} placeholder="Year" />
                                      )}
                                      {period.type && !["daily", "custom", "year"].includes(period.type) && (
                                        <select className="cb-select" value={period.number || ""} onChange={(e) => updatePeriod({ number: e.target.value })}>
                                          <option value="">{period.type === "weekly" && isBookkeepingWork(t, selectedTemplate) ? "Select week" : "Select period"}</option>
                                          {Array.from({ length: period.type === "weekly" && isBookkeepingWork(t, selectedTemplate) ? 5 : periodNumberLimit(period.type) }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{period.type === "weekly" && isBookkeepingWork(t, selectedTemplate) ? `Week ${n}` : periodNumberLabel(period.type, n)}</option>)}
                                        </select>
                                      )}
                                    </div>
                                    {period.type === "daily" && <input type="date" className="cb-input" style={{ width: 180, marginTop: 6 }} value={period.start || ""} onChange={(e) => updatePeriod({ start: e.target.value })} />}
                                    {period.type === "custom" && (
                                      <div className="cb-field-row" style={{ marginTop: 6 }}>
                                        <input type="date" className="cb-input" value={period.start || ""} onChange={(e) => updatePeriod({ start: e.target.value })} />
                                        <span style={{ color: "var(--ink-faint)", alignSelf: "center" }}>to</span>
                                        <input type="date" className="cb-input" value={period.end || ""} min={period.start || undefined} onChange={(e) => updatePeriod({ end: e.target.value })} />
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                              {checked && disabledForNewClient && (
                                <div className="cb-hint" style={{ marginTop: 4 }}>
                                  Add the client first, then add a bank account, then create this task.
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              ) : (
                <input spellCheck={false} lang="en" className="cb-input" placeholder={taskNamePlaceholder(null, taskType)} value={customName} readOnly={karbonWritable} onChange={(e) => setCustomName(e.target.value)} />
              )}
            </div>

            {taskMode === "custom" && (
              <div className="cb-field-row">
                <div className="cb-field">
                  <label className="cb-label">Role</label>
                  <select className="cb-select" value={role} onChange={(e) => setRole(e.target.value)}>
                    <option value="">Select a role</option>
                    {roles.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
                  </select>
                </div>
                <div className="cb-field">
                  <label className="cb-label">Task Type</label>
                  <select className="cb-select" value={taskType} onChange={(e) => { const value = e.target.value; setTaskType(value); setCustomPeriod({ type: "", year: String(new Date().getFullYear()), number: "", start: "", end: "" }); if (value !== BUILTIN_HELPING_TASK_TYPE) setHelpedMemberId(""); }}>
                    <option value="">Select a task type</option>
                    {taskTypes.map((t) => <option key={t.id} value={t.name}>{t.name}</option>)}
                  </select>
                </div>
              </div>
            )}

            {taskMode === "custom" && customPeriodTypes.length > 0 && (
              <div className="cb-field">
                <label className="cb-label">Work period</label>
                <div className="cb-hint" style={{ marginBottom: 6 }}>{`Select a period now, or select it when submitting the task${customTaskType?.period_required ? " (required at completion)" : ""}.`}</div>
                <div className="cb-field-row">
                  <select className="cb-select" value={customPeriod.type} onChange={(e) => setCustomPeriod((p) => ({ ...p, type: e.target.value, number: "", start: "", end: "" }))}>
                    <option value="">Select later</option>
                    {customPeriodTypes.map((type) => <option key={type} value={type}>{PERIOD_TYPE_OPTIONS.find((o) => o.value === type)?.label || type}</option>)}
                  </select>
                  {customPeriod.type === "weekly" && isBookkeepingWork({ name: customName, task_type: taskType }) ? (
                    <input type="month" className="cb-input" value={monthInputValue(customPeriod)} onChange={(e) => setCustomPeriod((p) => ({ ...p, year: e.target.value.slice(0, 4), start: e.target.value ? `${e.target.value}-01` : "", number: "" }))} aria-label="Bookkeeping month" />
                  ) : customPeriod.type && !["daily", "custom"].includes(customPeriod.type) && (
                    <input type="number" min="2000" max="2100" className="cb-input" style={{ width: 110 }} value={customPeriod.year} onChange={(e) => setCustomPeriod((p) => ({ ...p, year: e.target.value }))} placeholder="Year" />
                  )}
                  {customPeriod.type && !["daily", "custom", "year"].includes(customPeriod.type) && (
                    <select className="cb-select" value={customPeriod.number} onChange={(e) => setCustomPeriod((p) => ({ ...p, number: e.target.value }))}>
                      <option value="">Select period</option>
                      {Array.from({ length: customPeriod.type === "weekly" && isBookkeepingWork({ name: customName, task_type: taskType }) ? 5 : periodNumberLimit(customPeriod.type) }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{periodNumberLabel(customPeriod.type, n)}</option>)}
                    </select>
                  )}
                </div>
                {customPeriod.type === "daily" && <input type="date" className="cb-input" style={{ marginTop: 6 }} value={customPeriod.start} onChange={(e) => setCustomPeriod((p) => ({ ...p, start: e.target.value }))} />}
                {customPeriod.type === "custom" && <div className="cb-field-row" style={{ marginTop: 6 }}>
                  <input type="date" className="cb-input" value={customPeriod.start} onChange={(e) => setCustomPeriod((p) => ({ ...p, start: e.target.value }))} />
                  <input type="date" className="cb-input" min={customPeriod.start || undefined} value={customPeriod.end} onChange={(e) => setCustomPeriod((p) => ({ ...p, end: e.target.value }))} />
                </div>}
              </div>
            )}

            {taskMode === "custom" && taskType === BUILTIN_HELPING_TASK_TYPE && (
              <div className="cb-field">
                <label className="cb-label">Helped / trained person <span style={{ color: "#C53B3B" }}>*</span></label>
                <select className="cb-select" value={helpedMemberId} onChange={(e) => setHelpedMemberId(e.target.value)}>
                  <option value="">Select a person</option>
                  {members.filter((m) => m.id !== ownerId).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
                <div className="cb-hint" style={{ marginTop: 5 }}>Required only for Helping/Training tasks.</div>
              </div>
            )}

            <div className="cb-field">
              <label className="cb-label">Assign to</label>
              {isAdminRole(currentUser.role) && !karbonWritable ? (
                <select className="cb-select" value={ownerId} onChange={(e) => { const value = e.target.value; setOwnerId(value); if (helpedMemberId === value) setHelpedMemberId(""); setHelpedMemberByTaskId((prev) => Object.fromEntries(Object.entries(prev).map(([k, v]) => [k, v === value ? "" : v]))); }}>
                  {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              ) : (
                <div className="cb-input" style={{ background: "var(--paper)", color: "var(--ink-soft)" }}>{currentUser.name} (you)</div>
              )}
            </div>
            {directPlan&&<div className="ww-new-task-plan">
              <div className="ww-slot-fields"><div className="cb-field"><label className="cb-label" htmlFor="new-planner-start">Start time (optional)</label><input id="new-planner-start" className="cb-input" type="time" disabled={taskMode==="template"&&selectedTaskIds.length>1} value={plannedTime} onChange={e=>{setPlannedTime(e.target.value);if(!e.target.value)setPlannedReminder(false);}}/></div><PlannerDurationFields id="new-planner-estimate" value={plannedEstimate} onChange={setPlannedEstimate} disabled={taskMode==="template"&&selectedTaskIds.length>1}/></div>
              {!(taskMode==="template"&&selectedTaskIds.length!==1)&&<PlannerEstimatedEnd start={parseClock(plannedTime)} duration={durationFromParts(plannedEstimate)}/>}
              {ownerId===currentUser.id&&ownerId===plannerContext?.ownerId&&!(taskMode==="template"&&selectedTaskIds.length!==1)&&meetingConflict(plannerContext.calendarBusy,parseClock(plannedTime),durationFromParts(plannedEstimate))&&<div className="ww-calendar-conflict" role="status">This time overlaps Google Calendar busy time. Choose another slot, or confirm the overlap when saving.</div>}
              {ownerId===currentUser.id&&<label className="ww-remind-option"><input type="checkbox" checked={plannedReminder&&parseClock(plannedTime)!==null&&!(taskMode==="template"&&selectedTaskIds.length!==1)} disabled={parseClock(plannedTime)===null||(taskMode==="template"&&selectedTaskIds.length!==1)} onChange={e=>setPlannedReminder(e.target.checked)}/><span><strong>Remind me at the scheduled start time</strong><small>{parseClock(plannedTime)===null?"Choose a start time to enable a reminder.":"Uses your existing ClockBook notification settings."}</small></span></label>}
              <p className="cb-hint">{taskMode==="template"&&selectedTaskIds.length>1?"Multiple template tasks are added to the selected day without a start time. Arrange each task separately.":"Planned time is an estimate. Actual time is recorded when the task timer runs."}</p>
            </div>}
            {canPlanForLater && !directPlan && <label className="cb-tmpl-task-option-checkbox">
              <input type="checkbox" className="cb-checkbox" checked={planForLater} onChange={e => setPlanForLater(e.target.checked)} />
              Plan for later
            </label>}
            {error && <div className="cb-error">{error}</div>}
          </div>
          <div className="cb-modal-foot">
            <button type="button" className="cb-btn cb-btn-ghost" onClick={onClose}>Cancel</button>
            {karbonPlanning && onKarbonSkip && <button type="button" className="cb-btn cb-btn-ghost" disabled={busy} onClick={onKarbonSkip}>Skip this work item</button>}
            {karbonPreview && !karbonCanCreate ? null : recoveringForgottenTime ? (
              <button
                type="button"
                className="cb-btn cb-btn-primary"
                disabled={busy || ownerId !== currentUser.id || (taskMode === "template" && selectedTaskIds.length !== 1)}
                title={taskMode === "template" && selectedTaskIds.length !== 1 ? "Select one task for the recovered time" : recoveryAllocationOnly ? "Create this task and add it to the recovery split" : "Create this task, add the forgotten time, and continue its timer"}
                onClick={(e) => handleSubmit(e, !recoveryAllocationOnly)}
              >
                {recoveryAllocationOnly ? "Create task" : "Recover & continue"}
              </button>
            ) : (
              <>
                <button type="submit" className="cb-btn cb-btn-primary" disabled={busy}>
                  {directPlan?"Create planned task":karbonPlanning ? "Add to Planner" : canPlanForLater && planForLater ? "Add to Planner" : taskMode === "template" && selectedTaskIds.length > 1 ? `Add ${selectedTaskIds.length} tasks` : "Add to dashboard"}
                </button>
                {!karbonPlanning && !directPlan && <button
                  type="button"
                  className="cb-btn cb-btn-primary"
                  disabled={busy || (canPlanForLater && planForLater) || ownerId !== currentUser.id || (taskMode === "template" && selectedTaskIds.length !== 1)}
                  title={ownerId !== currentUser.id ? "A timer can only be started for your own task" : (taskMode === "template" && selectedTaskIds.length !== 1 ? "Select one task to add and start" : "Add this task and start its timer immediately")}
                  onClick={(e) => handleSubmit(e, true)}
                >
                  Add & Start
                </button>}
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}

function StartCountModal({ task, onClose, onSubmit }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const label = task.tracks_number_label;
  return (
    <div className="cb-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cb-modal">
        <div className="cb-modal-head">
          <div className="cb-modal-title">Before you start</div>
          <button className="cb-icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="cb-modal-body">
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 13, color: "var(--ink-soft)" }}>{taskClientLabel(task)}{task.bank_account_name ? `: ${task.bank_account_name}` : ""}</div>
            <div style={{ fontSize: 16, fontWeight: 500 }}>{task.name}</div>
          </div>
          <div className="cb-field">
            <label className="cb-label">Starting {label.toLowerCase()}</label>
            <input
              type="number" className="cb-input" value={value} onChange={(e) => setValue(e.target.value)}
              autoFocus required
            />
          </div>
        </div>
        <div className="cb-modal-foot">
          <button className="cb-btn cb-btn-ghost" onClick={onClose}>Cancel</button>
          <button
            className="cb-btn cb-btn-primary" disabled={busy || value === ""}
            onClick={async () => { setBusy(true); await onSubmit(parseInt(value, 10)); }}
          >
            Start timer
          </button>
        </div>
      </div>
    </div>
  );
}

function LearningReferenceEditor({ label, items, onChange }) {
  function update(index, patch) {
    onChange(items.map((item, i) => i === index ? { ...item, ...patch } : item));
  }
  function remove(index) { onChange(items.filter((_, i) => i !== index)); }
  return (
    <div className="cb-field" style={{ minWidth: 0, marginBottom: 0 }}>
      <label className="cb-label">{label} <span style={{ fontWeight: 400, color: "var(--ink-faint)" }}>(optional)</span></label>
      <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
        {items.map((item, index) => (
          <div key={index} style={{ display: "grid", gridTemplateColumns: "minmax(0, .8fr) minmax(0, 1.45fr) 34px", gap: 7, alignItems: "center", minWidth: 0 }}>
            <input spellCheck={false} lang="en" className="cb-input" style={{ minWidth: 0 }} placeholder="Title / label" value={item.title} onChange={(e) => update(index, { title: e.target.value })} />
            <input className="cb-input" style={{ minWidth: 0 }} type="url" placeholder="https://..." value={item.url} onChange={(e) => update(index, { url: e.target.value })} />
            <button type="button" className="cb-icon-btn cb-btn-danger" title="Remove reference" aria-label={`Remove ${label} reference ${index + 1}`} onClick={() => remove(index)}><Trash2 size={13} /></button>
          </div>
        ))}
        <div>
          <button type="button" className="cb-btn cb-btn-sm" onClick={() => onChange([...items, { title: "", url: "" }])}><Plus size={13} />Add reference</button>
        </div>
      </div>
    </div>
  );
}

// Resolve the optional Karbon action before mounting the completion form. The form
// must not resize or insert a new action after the employee starts entering time.
function CompleteModal({ karbonCloseEnabled=false, ...props }) {
  const { task, now, onClose } = props;
  const [initialTotal] = useState(() => elapsedSeconds(task, now));
  const [checkRequired] = useState(() => karbonCloseEnabled);
  const [closeCapability, setCloseCapability] = useState(() => checkRequired ? null : false);
  useEffect(() => {
    if (!checkRequired) return;
    let active = true;
    const token = getToken();
    // A slow or failed optional integration must never block ordinary time submission.
    let settled = false;
    const finish = (available) => {
      if (!active || settled) return;
      settled = true;
      clearTimeout(timeout);
      setCloseCapability(token === getToken() && available === true);
    };
    const timeout = setTimeout(() => finish(false), 2500);
    Promise.resolve().then(() => active && !settled ? api.getKarbonCloseCapability(task.id) : null)
      .then(result => finish(result?.available === true))
      .catch(() => finish(false));
    return () => { active = false; clearTimeout(timeout); };
  }, [task.id, checkRequired]);
  if (closeCapability === null) {
    return (
      <div className="cb-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
        <div className="cb-modal" style={{ maxWidth: 480 }}>
          <div className="cb-modal-head">
            <div className="cb-modal-title">Complete task</div>
            <button className="cb-icon-btn" aria-label="Close" onClick={onClose}><X size={16} /></button>
          </div>
          <div className="cb-modal-body" role="status">Checking available submission options…</div>
          <div className="cb-modal-foot">
            <button className="cb-btn cb-btn-ghost" onClick={onClose}>Cancel</button>
          </div>
        </div>
      </div>
    );
  }
  return <CompleteTaskForm {...props} initialTrackedTotal={initialTotal} canClose={karbonCloseEnabled && closeCapability === true} />;
}

function CompleteTaskForm({ task, now, roles, taskTypes, clients, learningCategories = [], currentUser, onClose, onSubmit, initialTrackedTotal, canClose=false }) {
  const [note, setNote] = useState(task.note || "");
  const [endCount, setEndCount] = useState(task.end_count != null ? String(task.end_count) : "");
  const [busy, setBusy] = useState(false);
  const [role, setRole] = useState(task.role || "");
  const [taskType, setTaskType] = useState(task.task_type || "");
  const [learningCategory, setLearningCategory] = useState("");
  const [learningTopic, setLearningTopic] = useState("");
  const [whatILearned, setWhatILearned] = useState("");
  const [tdmReferences, setTdmReferences] = useState([]);
  const [articleReferences, setArticleReferences] = useState([]);
  const configuredPeriodTypes = useMemo(() => (
    (task.period_types || []).length > 0 ? [...(task.period_types || [])] : (task.needs_pay_period ? ["weekly", "fortnightly", "monthly"] : [])
  ), [task.period_types, task.needs_pay_period]);
  const needsPeriod = configuredPeriodTypes.length > 0;
  const periodRequired = !!task.period_required || (!!task.needs_pay_period && !(task.period_types || []).length);
  const [periodType, setPeriodType] = useState(task.period_type || task.pay_period_type || (configuredPeriodTypes.length === 1 ? configuredPeriodTypes[0] : ""));
  const [periodYear, setPeriodYear] = useState(task.period_year != null ? String(task.period_year) : String(new Date().getFullYear()));
  const [periodNumber, setPeriodNumber] = useState(task.period_number != null ? String(task.period_number) : (task.pay_period_number != null ? String(task.pay_period_number) : ""));
  const [periodStart, setPeriodStart] = useState(task.period_start || "");
  const [periodEnd, setPeriodEnd] = useState(task.period_end || "");
  const isWeeklyBookkeeping = periodType === "weekly" && isBookkeepingWork(task);
  const effectiveTaskType = task.task_type || taskType;
  const isLearningTask = effectiveTaskType === BUILTIN_LEARNING_TASK_TYPE;
  const learningNoteWordCount = whatILearned.trim() ? whatILearned.trim().split(/\s+/).filter((word) => /[A-Za-z0-9]/.test(word)).length : 0;
  const learningNoteTooShort = isLearningTask && learningNoteWordCount < MIN_LEARNING_NOTE_WORDS;
  const learningNoteTooLong = isLearningTask && learningNoteWordCount > MAX_LEARNING_NOTE_WORDS;
  const needsClient = task.client_id === UNASSIGNED_CLIENT_ID && !isLearningTask;
  const [clientId, setClientId] = useState(task.client_id === UNASSIGNED_CLIENT_ID ? "" : task.client_id);
  // Keep the snapshot from the original completion click, before the optional capability check.
  const [initialTotal] = useState(initialTrackedTotal);
  const trackedH = Math.floor(initialTotal / 3600);
  const trackedM = Math.round((initialTotal % 3600) / 60);
  const roundedTrackedSeconds = trackedH * 3600 + trackedM * 60;
  const [hours, setHours] = useState(String(trackedH));
  const [minutes, setMinutes] = useState(String(trackedM));
  const needsCount = !!task.tracks_number_label;
  const needsRole = !task.role;
  const needsTaskType = !task.task_type;

  const editedSeconds = (parseInt(hours || "0", 10) * 3600) + (parseInt(minutes || "0", 10) * 60);
  const isAdjusted = editedSeconds !== roundedTrackedSeconds;
  const [reductionWorkDate, setReductionWorkDate] = useState("");
  const automaticWorkDates = useMemo(() => {
    const dates = new Set();
    const zone = currentUser?.timezone_name || "Asia/Colombo";
    for (const seg of task.segments || []) {
      if (seg.source === "forgotten_time_recovery") continue;
      const start = new Date(seg.start).getTime();
      const end = seg.end ? new Date(seg.end).getTime() : now;
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
      const first = workDateKeyInTimeZone(new Date(start), zone);
      const last = workDateKeyInTimeZone(new Date(end - 1), zone);
      for (let d = first; d && d <= last;) {
        dates.add(d);
        if (d === last) break;
        const next = new Date(`${d}T00:00:00Z`);
        next.setUTCDate(next.getUTCDate() + 1);
        d = next.toISOString().slice(0, 10);
      }
    }
    return [...dates].sort();
  }, [task.segments, now, currentUser?.timezone_name]);
  const isReduction = isAdjusted && editedSeconds < initialTotal;
  const needsReductionDate = isReduction && automaticWorkDates.length > 1;
  // Calendar meetings, support and L&D have dedicated completion semantics.
  const canContinue = !task.source_calendar_event_id && !task.helped_member_id && !isLearningTask
    && !["Non-billable: Colleague Meeting", "Non-billable: Colleague Support", BUILTIN_LEARNING_TASK_TYPE].includes(effectiveTaskType);
  const localToday = workDateKeyInTimeZone(new Date(now), currentUser?.timezone_name || "Asia/Colombo");
  const continuingToday = task.status !== "running" && (task.segments || []).some(seg =>
    seg.start && workDateKeyInTimeZone(seg.start, currentUser?.timezone_name || "Asia/Colombo") < localToday &&
    new Date(seg.end || now).getTime() > new Date(seg.start).getTime());


  return (
    <div className="cb-overlay" onMouseDown={(e) => { if (!busy && e.target === e.currentTarget) onClose(); }}>
      <div className="cb-modal" style={isLearningTask ? { maxWidth: 760 } : canContinue && canClose ? { maxWidth: 650 } : canContinue ? { maxWidth: 525 } : canClose ? { maxWidth: 480 } : undefined}>
        <div className="cb-modal-head">
          <div className="cb-modal-title">Complete task</div>
          <button className="cb-icon-btn" disabled={busy} onClick={onClose}><X size={16} /></button>
        </div>
        <div className="cb-modal-body">
          <div style={{ marginBottom: isLearningTask ? 10 : 16 }}>
            <div style={{ fontSize: 13, color: "var(--ink-soft)" }}>{task.client_name}{task.bank_account_name ? `: ${task.bank_account_name}` : ""}</div>
            <div style={{ fontSize: 16, fontWeight: 500 }}>{task.name}</div>
            <div style={{ fontSize: 12, color: "var(--ink-faint)", marginTop: 4 }}>
              {task.role || "no role set yet"}, {task.task_type || "no task type set yet"}
            </div>
          </div>
          {needsClient && (
            <div className="cb-field">
              <label className="cb-label">Client</label>
              <SearchableSelect
                options={clients} value={clientId} onChange={setClientId}
                placeholder="Select the client before completing..." getLabel={(c) => c.name}
              />
              <div className="cb-hint">A client is required to complete this meeting.</div>
            </div>
          )}
          {(needsRole || needsTaskType) && (
            <div className="cb-field-row">
              {needsRole && (
                <div className="cb-field">
                  <label className="cb-label">Role</label>
                  <select className="cb-select" value={role} onChange={(e) => setRole(e.target.value)}>
                    <option value="">Select a role</option>
                    {roles.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
                  </select>
                </div>
              )}
              {needsTaskType && (
                <div className="cb-field">
                  <label className="cb-label">Task type</label>
                  <select className="cb-select" value={taskType} onChange={(e) => setTaskType(e.target.value)}>
                    <option value="">Select a task type</option>
                    {taskTypes.map((t) => <option key={t.id} value={t.name}>{t.name}</option>)}
                  </select>
                </div>
              )}
            </div>
          )}
          {needsPeriod && (
            <div className="cb-field">
              <label className="cb-label">Period{periodRequired ? " *" : ""}</label>
              <div className="cb-field-row">
                <select
                  className="cb-select" value={periodType}
                  onChange={(e) => { setPeriodType(e.target.value); setPeriodNumber(""); setPeriodStart(""); setPeriodEnd(""); }}
                >
                  <option value="">Select period type</option>
                  {configuredPeriodTypes.map((type) => {
                    const option = PERIOD_TYPE_OPTIONS.find((o) => o.value === type);
                    return <option key={type} value={type}>{option ? option.label : type}</option>;
                  })}
                </select>
                {isWeeklyBookkeeping ? (
                  <input
                    type="month" className="cb-input" style={{ width: 160 }}
                    value={periodStart && /^\d{4}-\d{2}/.test(periodStart) ? periodStart.slice(0, 7) : `${periodYear || new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`}
                    onChange={(e) => {
                      const month = e.target.value;
                      setPeriodYear(month ? month.slice(0, 4) : "");
                      setPeriodStart(month ? `${month}-01` : "");
                      setPeriodNumber("");
                    }}
                    aria-label="Bookkeeping month"
                  />
                ) : periodType && periodType !== "daily" && periodType !== "custom" && (
                  <input
                    type="number" min="2000" max="2100" className="cb-input" style={{ width: 110 }}
                    value={periodYear} onChange={(e) => setPeriodYear(e.target.value)} placeholder="Year"
                  />
                )}
                {periodType && !["daily", "custom", "year"].includes(periodType) && (
                  <select className="cb-select" value={periodNumber} onChange={(e) => setPeriodNumber(e.target.value)}>
                    <option value="">{isWeeklyBookkeeping ? "Select week" : "Select period"}</option>
                    {Array.from({ length: isWeeklyBookkeeping ? 5 : periodNumberLimit(periodType) }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>{isWeeklyBookkeeping ? `Week ${n}` : periodNumberLabel(periodType, n)}</option>
                    ))}
                  </select>
                )}
              </div>
              {periodType === "daily" && (
                <input type="date" className="cb-input" style={{ width: 180, marginTop: 6 }} value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />
              )}
              {periodType === "custom" && (
                <div className="cb-field-row" style={{ marginTop: 6 }}>
                  <input type="date" className="cb-input" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />
                  <span style={{ color: "var(--ink-faint)", alignSelf: "center" }}>to</span>
                  <input type="date" className="cb-input" value={periodEnd} min={periodStart || undefined} onChange={(e) => setPeriodEnd(e.target.value)} />
                </div>
              )}
              <div className="cb-hint">What period this work relates to. This does not change the date the time was actually worked.{periodRequired ? " Required to complete this task." : ""}</div>
            </div>
          )}
          <div className="cb-field">
            <label className="cb-label">Time to record</label>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input
                type="number" min="0" className="cb-input" style={{ width: 80 }}
                value={hours} onChange={(e) => setHours(e.target.value)}
              />
              <span style={{ color: "var(--ink-soft)" }}>h</span>
              <input
                type="number" min="0" max="59" className="cb-input" style={{ width: 80 }}
                value={minutes} onChange={(e) => setMinutes(e.target.value)}
              />
              <span style={{ color: "var(--ink-soft)" }}>m</span>
            </div>
            <div className="cb-hint">
              Tracked: {formatHM(initialTotal)} ({decimalHours(initialTotal)}h){isAdjusted ? ", you are changing this" : ""}
            </div>
            {isAdjusted && (
              <div className="cb-hint">The tracked time is kept on record either way, it helps to explain the change in the note below.</div>
            )}
            {needsReductionDate && (
              <div style={{ marginTop: 8 }}>
                <label className="cb-label">Work date to reduce *</label>
                <select className="cb-select" value={reductionWorkDate} onChange={(e) => setReductionWorkDate(e.target.value)}>
                  <option value="">Select the date the excess time occurred</option>
                  {automaticWorkDates.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
                <div className="cb-hint">The entire reduction applies to this date only. Recovered time and other dates are not changed.</div>
              </div>
            )}
          </div>
          {needsCount && (
            <div className="cb-field">
              <label className="cb-label">Ending {task.tracks_number_label.toLowerCase()}</label>
              <input type="number" className="cb-input" value={endCount} onChange={(e) => setEndCount(e.target.value)} required />
              {task.start_count != null && (
                <div className="cb-hint">Started at {task.start_count}</div>
              )}
            </div>
          )}
          {isLearningTask && (
            <div style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 12, marginBottom: 10, background: "var(--paper-soft)" }}>
              <div className="cb-group-title" style={{ marginBottom: 8 }}>Learning & Development details</div>
              <div style={{ display: "grid", gridTemplateColumns: "minmax(0, .9fr) minmax(0, 1.4fr)", gap: 10, alignItems: "end" }}>
                <div className="cb-field" style={{ marginBottom: 10 }}>
                  <label className="cb-label">Major Category *</label>
                  <select className="cb-select" value={learningCategory} onChange={(e) => setLearningCategory(e.target.value)}>
                    <option value="">Select category</option>
                    {learningCategories.map((c) => <option key={c.id || c.name} value={c.name}>{c.name}</option>)}
                  </select>
                </div>
                <div className="cb-field" style={{ marginBottom: 10 }}>
                  <label className="cb-label">Topic *</label>
                  <input spellCheck={false} lang="en" className="cb-input" value={learningTopic} onChange={(e) => setLearningTopic(e.target.value)} placeholder="What subject did you learn about?" />
                </div>
              </div>
              <div className="cb-field" style={{ marginBottom: 10 }}>
                <label className="cb-label">What I Learned *</label>
                <textarea
                  spellCheck={false}
                  lang="en"
                  className="cb-textarea"
                  rows={3}
                  value={whatILearned}
                  onChange={(e) => setWhatILearned(e.target.value)}
                  onPaste={(e) => e.preventDefault()}
                  onDrop={(e) => e.preventDefault()}
                  placeholder="Write a short note in your own words."
                />
                <div style={{ marginTop: 5, fontSize: 12, color: (learningNoteTooShort && whatILearned.trim()) || learningNoteTooLong ? "var(--danger)" : "var(--ink-faint)" }}>
                  Paste disabled · {MIN_LEARNING_NOTE_WORDS}–{MAX_LEARNING_NOTE_WORDS} words{whatILearned.trim() ? ` · ${learningNoteWordCount} entered` : ""}
                </div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 12, alignItems: "start" }}>
                <LearningReferenceEditor label="TDM References" items={tdmReferences} onChange={setTdmReferences} />
                <LearningReferenceEditor label="Articles / External References" items={articleReferences} onChange={setArticleReferences} />
              </div>
            </div>
          )}
          <div className="cb-field">
            <label className="cb-label"><StickyNote size={12} style={{ verticalAlign: -1, marginRight: 4 }} />Note (optional)</label>
            <textarea spellCheck={false} lang="en" className="cb-textarea" rows={2} placeholder="Anything worth flagging for this entry" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
        <div className="cb-modal-foot" style={canClose ? { alignItems: "center", gap: 8 } : undefined}>
          {canClose&&<button
            className="cb-btn" style={{ marginRight: "auto" }} disabled={busy || (needsReductionDate && !automaticWorkDates.includes(reductionWorkDate)) || (needsClient && !clientId) || (needsCount && endCount === "") || (needsRole && !role) || (needsTaskType && !taskType)
              || (isLearningTask && (!learningCategory || !learningTopic.trim() || learningNoteTooShort || learningNoteTooLong))
              || (periodRequired && (!periodType
                || (periodType === "daily" && !periodStart)
                || (periodType === "custom" && (!periodStart || !periodEnd))
                || (periodType === "year" && !periodYear)
                || (!["daily", "custom", "year"].includes(periodType) && (!periodYear || !periodNumber))
                || (isWeeklyBookkeeping && !periodStart)))}
            onClick={async () => {
              if(!window.confirm("Submit time and mark the linked Karbon work completed? Any existing secondary status will be cleared."))return;
              setBusy(true);
              await onSubmit(
                task.id, note, needsCount ? parseInt(endCount, 10) : null, isAdjusted ? editedSeconds : null,
                needsRole ? role : null, needsTaskType ? taskType : null, needsClient ? clientId : null,
                needsPeriod ? {
                  type: periodType, year: periodYear ? parseInt(periodYear, 10) : null,
                  number: periodNumber ? parseInt(periodNumber, 10) : null, start: periodStart || null, end: periodEnd || null,
                } : null,
                isLearningTask ? {
                  category: learningCategory, topic: learningTopic.trim(), whatILearned: whatILearned.trim(),
                  tdmReferences: tdmReferences.filter((r) => r.url.trim()).map((r) => ({ title: r.title.trim(), url: r.url.trim() })),
                  articleReferences: articleReferences.filter((r) => r.url.trim()).map((r) => ({ title: r.title.trim(), url: r.url.trim() })),
                } : null,
                needsReductionDate ? reductionWorkDate : null, true
              );
              setBusy(false);
            }}
          >
            <CheckCircle2 size={14} />Submit &amp; close
          </button>}
          <button className="cb-btn cb-btn-ghost" disabled={busy} onClick={onClose}>Cancel</button>
          {canContinue && (
          <button
            className="cb-btn" disabled={busy || (needsReductionDate && !automaticWorkDates.includes(reductionWorkDate)) || (needsClient && !clientId) || (needsCount && endCount === "") || (needsRole && !role) || (needsTaskType && !taskType)
              || (isLearningTask && (!learningCategory || !learningTopic.trim() || learningNoteTooShort || learningNoteTooLong))
              || (periodRequired && (!periodType
                || (periodType === "daily" && !periodStart)
                || (periodType === "custom" && (!periodStart || !periodEnd))
                || (periodType === "year" && !periodYear)
                || (!["daily", "custom", "year"].includes(periodType) && (!periodYear || !periodNumber))
                || (isWeeklyBookkeeping && !periodStart)))}
            onClick={async () => {
              setBusy(true);
              await onSubmit(
                task.id, note, needsCount ? parseInt(endCount, 10) : null, isAdjusted ? editedSeconds : null,
                needsRole ? role : null, needsTaskType ? taskType : null, needsClient ? clientId : null,
                needsPeriod ? {
                  type: periodType, year: periodYear ? parseInt(periodYear, 10) : null,
                  number: periodNumber ? parseInt(periodNumber, 10) : null, start: periodStart || null, end: periodEnd || null,
                } : null,
                isLearningTask ? {
                  category: learningCategory, topic: learningTopic.trim(), whatILearned: whatILearned.trim(),
                  tdmReferences: tdmReferences.filter((r) => r.url.trim()).map((r) => ({ title: r.title.trim(), url: r.url.trim() })),
                  articleReferences: articleReferences.filter((r) => r.url.trim()).map((r) => ({ title: r.title.trim(), url: r.url.trim() })),
                } : null,
                needsReductionDate ? reductionWorkDate : null, false, true
              );
              setBusy(false);
            }}
          >
            Submit &amp; continue
          </button>
          )}
          <button
            className="cb-btn cb-btn-primary" disabled={busy || (needsReductionDate && !automaticWorkDates.includes(reductionWorkDate)) || (needsClient && !clientId) || (needsCount && endCount === "") || (needsRole && !role) || (needsTaskType && !taskType)
              || (isLearningTask && (!learningCategory || !learningTopic.trim() || learningNoteTooShort || learningNoteTooLong))
              || (periodRequired && (!periodType
                || (periodType === "daily" && !periodStart)
                || (periodType === "custom" && (!periodStart || !periodEnd))
                || (periodType === "year" && !periodYear)
                || (!["daily", "custom", "year"].includes(periodType) && (!periodYear || !periodNumber))
                || (isWeeklyBookkeeping && !periodStart)))}
            onClick={async () => {
              setBusy(true);
              await onSubmit(
                task.id, note, needsCount ? parseInt(endCount, 10) : null, isAdjusted ? editedSeconds : null,
                needsRole ? role : null, needsTaskType ? taskType : null, needsClient ? clientId : null,
                needsPeriod ? {
                  type: periodType, year: periodYear ? parseInt(periodYear, 10) : null,
                  number: periodNumber ? parseInt(periodNumber, 10) : null, start: periodStart || null, end: periodEnd || null,
                } : null,
                isLearningTask ? {
                  category: learningCategory, topic: learningTopic.trim(), whatILearned: whatILearned.trim(),
                  tdmReferences: tdmReferences.filter((r) => r.url.trim()).map((r) => ({ title: r.title.trim(), url: r.url.trim() })),
                  articleReferences: articleReferences.filter((r) => r.url.trim()).map((r) => ({ title: r.title.trim(), url: r.url.trim() })),
                } : null,
                needsReductionDate ? reductionWorkDate : null
              );
              setBusy(false);
            }}
          >
            <CheckCircle2 size={14} />Submit
          </button>
          {canContinue && <div className="cb-hint" style={{ flexBasis: "100%", textAlign: "left", marginTop: 4 }}>{continuingToday ? "Submit & continue creates today’s task in To Do. Start it when you are ready." : "Submit & continue plans the remaining work for the next working day."}</div>}
          {canClose && <div className="cb-hint" style={{ flexBasis: "100%", textAlign: "left", marginTop: 4 }}>Submit &amp; close also marks the linked Karbon work item as completed.</div>}
        </div>
      </div>
    </div>
  );
}

function InviteMemberModal({ onClose, onInvite, currentUser }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("member");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(null);
  const [copied, setCopied] = useState(false);

  function inviteUrl(token) {
    return `${window.location.origin}${window.location.pathname}?invite=${encodeURIComponent(token)}`;
  }

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const result = await onInvite(name, email, role);
      setCreated(result);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    if (!created?.token) return;
    const ok = await copyToClipboard(inviteUrl(created.token));
    setCopied(ok);
    if (!ok) window.prompt("Copy invitation link", inviteUrl(created.token));
  }

  return (
    <div className="cb-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cb-modal">
        <div className="cb-modal-head">
          <div className="cb-modal-title">Invite teammate</div>
          <button className="cb-icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        {!created ? (
          <form onSubmit={submit}>
            <div className="cb-modal-body">
              <div className="cb-field">
                <label className="cb-label">Name</label>
                <input spellCheck={false} lang="en" className="cb-input" value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="e.g. Priya Nair" required />
              </div>
              <div className="cb-field">
                <label className="cb-label">Email</label>
                <input className="cb-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="e.g. priya@firm.com" required />
              </div>
              <div className="cb-field">
                <label className="cb-label">Access</label>
                <select className="cb-select" value={role} onChange={(e) => setRole(e.target.value)}>
                  <option value="member">Staff</option>
                  <option value="admin">Admin</option>
                  {currentUser?.role === "super_admin" && <option value="super_admin">Super Admin</option>}
                </select>
              </div>
              <div className="cb-hint">ClockBook sends a secure invitation by email. The link is valid for 7 days. New users choose their own password; existing ClockBook users keep their current login.</div>
              {error && <div className="cb-error">{error}</div>}
            </div>
            <div className="cb-modal-foot">
              <button type="button" className="cb-btn cb-btn-ghost" onClick={onClose}>Cancel</button>
              <button type="submit" className="cb-btn cb-btn-primary" disabled={busy}>{busy ? "Sending..." : "Send invitation"}</button>
            </div>
          </form>
        ) : (
          <>
            <div className="cb-modal-body">
              <div className={created.email_status === "sent" ? "cb-notice" : "cb-error"} style={{ marginBottom: 12 }}>
                {created.email_status === "sent"
                  ? <>Invitation emailed to <strong>{created.email}</strong> · {roleLabel(created.role)}</>
                  : <>Invitation created for <strong>{created.email}</strong>, but the email was not sent. {created.email_error || "Copy the link below instead."}</>}
              </div>
              <div className="cb-field">
                <label className="cb-label">Invitation link</label>
                <input spellCheck={false} lang="en" className="cb-input" value={inviteUrl(created.token)} readOnly onFocus={(e) => e.target.select()} />
              </div>
              <div className="cb-hint">You can also copy this link manually. ClockBook stores only a hash of the invitation token, so this exact link is shown only now unless you resend the invitation later.</div>
            </div>
            <div className="cb-modal-foot">
              <button type="button" className="cb-btn cb-btn-ghost" onClick={onClose}>Done</button>
              <button type="button" className="cb-btn cb-btn-primary" onClick={copyLink}><Copy size={14} />{copied ? "Copied" : "Copy link"}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function ManualAddMemberModal({ onClose, onAdd }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError("");
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    setBusy(true);
    try {
      await onAdd(name, email, password);
      onClose();
    } catch (err) {
      setError(err.message || "Could not add staff member");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cb-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cb-modal">
        <div className="cb-modal-head">
          <div className="cb-modal-title">Add staff manually</div>
          <button className="cb-icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <form onSubmit={submit}>
          <div className="cb-modal-body">
            <div className="cb-field">
              <label className="cb-label">Name</label>
              <input spellCheck={false} lang="en" className="cb-input" value={name} onChange={(e) => setName(e.target.value)} autoFocus required />
            </div>
            <div className="cb-field">
              <label className="cb-label">Email</label>
              <input className="cb-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div className="cb-field">
              <label className="cb-label">Temporary password</label>
              <input className="cb-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required />
            </div>
            <div className="cb-hint">Creates a Staff account directly in this workspace. Use Invite teammate when the person should set their own password or already has a ClockBook login.</div>
            {error && <div className="cb-error">{error}</div>}
          </div>
          <div className="cb-modal-foot">
            <button type="button" className="cb-btn cb-btn-ghost" onClick={onClose}>Cancel</button>
            <button type="submit" className="cb-btn cb-btn-primary" disabled={busy}>{busy ? "Adding..." : "Add staff"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function WorkPeriodTypePicker({ value, onChange, open, onOpenChange }) {
  const buttonRef = useRef(null);
  const menuRef = useRef(null);
  const [position, setPosition] = useState({ top: 0, left: 0 });

  useEffect(() => {
    if (!open) return;
    function handleClickOutside(e) {
      const clickedButton = buttonRef.current && buttonRef.current.contains(e.target);
      const clickedMenu = menuRef.current && menuRef.current.contains(e.target);
      if (!clickedButton && !clickedMenu) onOpenChange(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open, onOpenChange]);

  useLayoutEffect(() => {
    if (!open || !buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    const menuHeight = menuRef.current ? menuRef.current.getBoundingClientRect().height : 300;
    const menuWidth = menuRef.current ? menuRef.current.getBoundingClientRect().width : 210;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < menuHeight + 12 && rect.top > menuHeight + 12;
    setPosition({
      top: openUpward ? Math.max(8, rect.top - menuHeight - 4) : Math.min(window.innerHeight - menuHeight - 8, rect.bottom + 4),
      left: Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - menuWidth - 8)),
    });
  }, [open]);

  const label = value.length === 0
    ? "Not required"
    : value.length === 1
      ? (GENERIC_PERIOD_TYPE_OPTIONS.find((o) => o.value === value[0])?.label || value[0])
      : `${value.length} types`;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="cb-select"
        style={{ cursor: "pointer", minWidth: 132, paddingTop: 7, paddingBottom: 7, textAlign: "left" }}
        title="Choose which work periods are valid for this task. The actual period is optional at start and required at completion."
        onClick={() => onOpenChange(!open)}
      >
        {label}
      </button>
      {open && createPortal(
        <div
          ref={menuRef}
          style={{
            position: "fixed", top: position.top, left: position.left, zIndex: 1000,
            background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 8,
            padding: 10, minWidth: 190, boxShadow: "var(--shadow)",
          }}
        >
          <div style={{ fontSize: 11.5, color: "var(--ink-soft)", marginBottom: 6 }}>For Bookkeeping, Year-End, tax and other non-payroll work.</div>
          {GENERIC_PERIOD_TYPE_OPTIONS.map((option) => (
            <label key={option.value} style={{ display: "flex", gap: 8, alignItems: "center", padding: "4px 2px", fontSize: 12.5 }}>
              <input
                type="checkbox" className="cb-checkbox" checked={value.includes(option.value)}
                onChange={(e) => onChange(e.target.checked ? [...value, option.value] : value.filter((x) => x !== option.value))}
              />
              {option.label}
            </label>
          ))}
        </div>,
        document.querySelector(".cb-root") || document.body
      )}
    </>
  );
}

function TemplateTaskEditor({ template, task, roles, taskTypes, trackedMetrics, onUpdateTask, onDeleteTask, onMoveTask, canMoveUp, canMoveDown, active = true }) {
  const [name, setName] = useState(task.name);
  const [role, setRole] = useState(task.role);
  const [taskType, setTaskType] = useState(task.task_type);
  const [requiresBank, setRequiresBank] = useState(!!task.requires_bank_account);
  const [periodTypes, setPeriodTypes] = useState((task.period_types || []).length ? task.period_types : (task.needs_pay_period ? ["weekly", "fortnightly", "monthly"] : []));
  const [periodRequired, setPeriodRequired] = useState(!!task.period_required || !!task.needs_pay_period || (task.period_types || []).length > 0);
  const [tracksLabel, setTracksLabel] = useState(task.tracks_number_label);
  const [saving, setSaving] = useState(false);
  const [periodPickerOpen, setPeriodPickerOpen] = useState(false);
  useEffect(() => { if (!active) setPeriodPickerOpen(false); }, [active]);

  // Resyncs local state whenever the underlying task actually changes, e.g. after a save
  // completes and fresh data comes back, or if this same slot ends up showing a different
  // task. Editing always happens on a local copy, so two fields changed in quick succession
  // can never race each other and accidentally revert one of them.
  useEffect(() => {
    setName(task.name);
    setRole(task.role);
    setTaskType(task.task_type);
    setRequiresBank(!!task.requires_bank_account);
    setPeriodTypes((task.period_types || []).length ? task.period_types : (task.needs_pay_period ? ["weekly", "fortnightly", "monthly"] : []));
    setPeriodRequired(!!task.period_required || !!task.needs_pay_period || (task.period_types || []).length > 0);
    setTracksLabel(task.tracks_number_label);
  }, [task.id, task.name, task.role, task.task_type, task.requires_bank_account, task.needs_pay_period, task.period_types, task.period_required, task.tracks_number_label]);

  const isDirty = name !== task.name || role !== task.role || taskType !== task.task_type
    || requiresBank !== !!task.requires_bank_account
    || periodRequired !== (!!task.period_required || !!task.needs_pay_period || (task.period_types || []).length > 0)
    || JSON.stringify(periodTypes) !== JSON.stringify((task.period_types || []).length ? task.period_types : (task.needs_pay_period ? ["weekly", "fortnightly", "monthly"] : [])) || tracksLabel !== task.tracks_number_label;

  async function handleSave() {
    setSaving(true);
    try {
      await onUpdateTask(template.id, task.id, {
        name, role, task_type: taskType, requires_bank_account: requiresBank,
        needs_pay_period: false, period_types: periodTypes, period_required: periodRequired, tracks_number_label: tracksLabel,
      });
      setPeriodPickerOpen(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="cb-tmpl-task-block">
      <div className="cb-tmpl-task-row">
        <input spellCheck={false} lang="en" className="cb-input" value={name} onChange={(e) => setName(e.target.value)} />
        <select className="cb-select" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="">No role</option>
          {roles.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
          {role && !roles.some((r) => r.name === role) && (
            <option value={role}>{role}</option>
          )}
        </select>
        <select className="cb-select" value={taskType} onChange={(e) => setTaskType(e.target.value)}>
          <option value="">No task type</option>
          {taskTypes.map((t) => <option key={t.id} value={t.name}>{t.name}</option>)}
          {taskType && !taskTypes.some((t) => t.name === taskType) && (
            <option value={taskType}>{taskType}</option>
          )}
        </select>
        <div style={{ display: "flex", gap: 4 }}>
          <button className="cb-icon-btn" type="button" title="Move up" disabled={!canMoveUp} onClick={() => onMoveTask(template.id, task.id, -1)}><ChevronUp size={13} /></button>
          <button className="cb-icon-btn" type="button" title="Move down" disabled={!canMoveDown} onClick={() => onMoveTask(template.id, task.id, 1)}><ChevronDown size={13} /></button>
          <button className="cb-icon-btn cb-btn-danger" type="button" onClick={() => onDeleteTask(template.id, task.id)}><Trash2 size={13} /></button>
        </div>
      </div>
      <div className="cb-tmpl-task-options">
        <div className="cb-template-task-checks">
          <label className="cb-tmpl-task-option-checkbox">
            <input
              type="checkbox" className="cb-checkbox" checked={requiresBank}
              onChange={(e) => setRequiresBank(e.target.checked)}
            />
            Requires a bank account
          </label>
          <label className="cb-tmpl-task-option-checkbox" title={periodTypes.length === 0 ? "Choose at least one Work period type first" : ""}>
            <input
              type="checkbox" className="cb-checkbox" checked={periodRequired}
              disabled={periodTypes.length === 0}
              onChange={(e) => setPeriodRequired(e.target.checked)}
            />
            Require period on completion
          </label>
        </div>
        <div className="cb-template-task-option-field">
          <span className="cb-template-option-label">Work period</span>
          <WorkPeriodTypePicker
            value={periodTypes}
            onChange={(next) => { setPeriodTypes(next); if (next.length === 0) setPeriodRequired(false); }}
            open={active && periodPickerOpen}
            onOpenChange={setPeriodPickerOpen}
          />
        </div>
        <div className="cb-template-task-option-field">
          <span className="cb-template-option-label">Tracking</span>
          <select
            className="cb-select cb-tmpl-task-tracks-input"
            value={tracksLabel}
            onChange={(e) => setTracksLabel(e.target.value)}
          >
          <option value="">Not tracked</option>
          {trackedMetrics.map((m) => <option key={m.id} value={m.name}>{m.name}</option>)}
            {tracksLabel && !trackedMetrics.some((m) => m.name === tracksLabel) && (
              <option value={tracksLabel}>{tracksLabel}</option>
            )}
          </select>
        </div>
        {isDirty && (
          <button className="cb-btn cb-btn-sm cb-btn-primary" disabled={saving} onClick={handleSave} style={{ justifySelf: "start" }}>
            {saving ? "Saving..." : "Save"}
          </button>
        )}
      </div>
    </div>
  );
}

function TemplateEditor({ template, isAdmin, roles, taskTypes, trackedMetrics, onAddTask, onUpdateTask, onDeleteTask, onMoveTask, onDeleteTemplate, onRenameTemplate, active, editRequest, onBack }) {
  const [isEditingHeader, setIsEditingHeader] = useState(false);
  const [editedField, setEditedField] = useState(template.field);
  const [editedName, setEditedName] = useState(template.name);
  const [editedCategory, setEditedCategory] = useState(template.category || "");
  const [renaming, setRenaming] = useState(false);

  function startEditingHeader(e) {
    e.stopPropagation();
    setEditedField(template.field);
    setEditedName(template.name);
    setEditedCategory(template.category || "");
    setIsEditingHeader(true);
  }

  async function saveHeader() {
    const field = editedField.trim();
    const name = editedName.trim();
    if (!field || !name) return;
    const category = editedCategory.trim();
    if (field === template.field && name === template.name && category === (template.category || "")) {
      setIsEditingHeader(false);
      return;
    }
    setRenaming(true);
    try {
      await onRenameTemplate(template.id, field, name, category);
      setIsEditingHeader(false);
    } finally {
      setRenaming(false);
    }
  }
  useEffect(() => {
    if (!active || !isAdmin || !editRequest) return;
    setEditedField(template.field);
    setEditedName(template.name);
    setEditedCategory(template.category || "");
    setIsEditingHeader(true);
  }, [editRequest]);

  const [addingTask, setAddingTask] = useState(false);
  const [tName, setTName] = useState("");
  const [tRole, setTRole] = useState("");
  const [tType, setTType] = useState("");
  const [tRequiresBank, setTRequiresBank] = useState(false);
  const [tPeriodTypes, setTPeriodTypes] = useState([]);
  const [tPeriodRequired, setTPeriodRequired] = useState(false);
  const [tPeriodPickerOpen, setTPeriodPickerOpen] = useState(false);
  const [tTracksLabel, setTTracksLabel] = useState("");
  useEffect(() => { if (!active) setTPeriodPickerOpen(false); }, [active]);

  async function addTask(e) {
    e.preventDefault();
    if (!tName.trim()) return;
    await onAddTask(template.id, {
      name: tName.trim(), role: tRole.trim(), task_type: tType.trim(),
      requires_bank_account: tRequiresBank, needs_pay_period: false, period_types: tPeriodTypes, period_required: tPeriodRequired, tracks_number_label: tTracksLabel.trim(),
    });
    setTName(""); setTRole(""); setTType(""); setTRequiresBank(false); setTPeriodTypes([]); setTPeriodRequired(false); setTPeriodPickerOpen(false); setTTracksLabel(""); setAddingTask(false);
  }

  return (
    <section className="cb-template-detail-page" hidden={!active}>
      <button type="button" className="cb-template-back" onClick={onBack}><ChevronLeft size={17} />Back to templates</button>
      <div className="cb-page-head cb-template-detail-head">
        <div>
          <div className="cb-page-title cb-serif" tabIndex={-1} data-template-detail-title>{template.name}</div>
          <div className="cb-template-detail-meta">
            {String(template.field || "").trim().toLowerCase() !== String(template.name || "").trim().toLowerCase() && template.field && <span>{template.field}</span>}
            <span className={`cb-template-category ${template.category ? "" : "cb-template-category-fallback"}`}>{template.category || "Use task types"}</span>
            <span>{template.tasks.length} task{template.tasks.length === 1 ? "" : "s"}</span>
          </div>
        </div>
        {isAdmin && !isEditingHeader && <button className="cb-btn" type="button" onClick={startEditingHeader}><Edit3 size={14} />Edit details</button>}
      </div>
      {isAdmin && isEditingHeader && <div className="cb-tmpl-card cb-template-detail-rename">
            <div className="cb-template-rename">
              <label className="cb-field"><span className="cb-label">Field</span><input spellCheck={false} lang="en" className="cb-input" value={editedField} onChange={(e) => setEditedField(e.target.value)} placeholder="Field" autoFocus={active} /></label>
              <label className="cb-field"><span className="cb-label">Template name</span><input spellCheck={false} lang="en" className="cb-input" value={editedName} onChange={(e) => setEditedName(e.target.value)} placeholder="Template name" /></label>
              <label className="cb-field"><span className="cb-label">Main category</span><select className="cb-select" value={editedCategory} onChange={(e) => setEditedCategory(e.target.value)}>
                <option value="">Use each task's Task Type</option>
                {TEMPLATE_CATEGORY_OPTIONS.map((c) => <option key={c} value={c}>{c}</option>)}
              </select></label>
              <div className="cb-client-actions">
                <button className="cb-btn cb-btn-sm cb-btn-primary" disabled={renaming} onClick={saveHeader}>Save</button>
                <button className="cb-btn cb-btn-sm cb-btn-ghost" disabled={renaming} onClick={() => setIsEditingHeader(false)}>Cancel</button>
              </div>
            </div>
      </div>}
      <div className="cb-tmpl-card cb-template-detail-tasks">
        <div className="cb-template-task-heading">
          <strong>Template tasks</strong>
          {isAdmin && <button className="cb-btn cb-btn-primary cb-btn-sm" onClick={() => setAddingTask(v => !v)}><Plus size={13} />{addingTask ? "Cancel new task" : "Add task"}</button>}
        </div>
          {isAdmin && (template.tasks.length > 0 || addingTask) && <div className="cb-tmpl-task-row cb-template-task-labels"><span>Task name</span><span>Role</span><span>Task type</span><span>Actions</span></div>}
          {template.tasks.map((t, taskIndex) =>
            isAdmin ? (
              <TemplateTaskEditor
                key={t.id} template={template} task={t} active={active} roles={roles} taskTypes={taskTypes} trackedMetrics={trackedMetrics}
                onUpdateTask={onUpdateTask} onDeleteTask={onDeleteTask} onMoveTask={onMoveTask}
                canMoveUp={taskIndex > 0} canMoveDown={taskIndex < template.tasks.length - 1}
              />
            ) : (
              <div className="cb-row" key={t.id}>
                <div className="cb-row-main">
                  <div className="cb-row-task">{t.name}</div>
                  <div className="cb-row-meta">
                    {t.role && <span>{t.role}</span>}
                    {t.task_type && <span>{t.task_type}</span>}
                    {t.requires_bank_account && <span>Needs a bank account</span>}
                    {(t.period_types || []).length > 0 && <span>{t.period_required ? "Period required at completion" : "Period available"}</span>}
                    {t.tracks_number_label && <span>Tracks: {t.tracks_number_label}</span>}
                  </div>
                </div>
              </div>
            )
          )}
          {isAdmin && addingTask && (
            <form className="cb-tmpl-task-block" onSubmit={addTask}>
              <div className="cb-tmpl-task-row">
                <input spellCheck={false} lang="en" className="cb-input" placeholder={taskNamePlaceholder(template, tType)} value={tName} onChange={(e) => setTName(e.target.value)} autoFocus={active} />
                <select className="cb-select" value={tRole} onChange={(e) => setTRole(e.target.value)}>
                  <option value="">No role</option>
                  {roles.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
                </select>
                <select className="cb-select" value={tType} onChange={(e) => setTType(e.target.value)}>
                  <option value="">No task type</option>
                  {taskTypes.map((t) => <option key={t.id} value={t.name}>{t.name}</option>)}
                </select>
                <button type="submit" className="cb-icon-btn"><Plus size={13} /></button>
              </div>
              <div className="cb-tmpl-task-options">
                <div className="cb-template-task-checks">
                  <label className="cb-tmpl-task-option-checkbox">
                    <input type="checkbox" className="cb-checkbox" checked={tRequiresBank} onChange={(e) => setTRequiresBank(e.target.checked)} />
                    Requires a bank account
                  </label>
                  <label className="cb-tmpl-task-option-checkbox" title={tPeriodTypes.length === 0 ? "Choose at least one Work period type first" : ""}>
                    <input type="checkbox" className="cb-checkbox" checked={tPeriodRequired} disabled={tPeriodTypes.length === 0} onChange={(e) => setTPeriodRequired(e.target.checked)} />
                    Require period on completion
                  </label>
                </div>
                <div className="cb-template-task-option-field">
                  <span className="cb-template-option-label">Work period</span>
                  <WorkPeriodTypePicker
                    value={tPeriodTypes}
                    onChange={(next) => { setTPeriodTypes(next); if (next.length === 0) setTPeriodRequired(false); }}
                    open={active && tPeriodPickerOpen}
                    onOpenChange={setTPeriodPickerOpen}
                  />
                </div>
                <div className="cb-template-task-option-field">
                  <span className="cb-template-option-label">Tracking</span>
                  <select
                    className="cb-select cb-tmpl-task-tracks-input"
                    value={tTracksLabel}
                    onChange={(e) => setTTracksLabel(e.target.value)}
                  >
                    <option value="">Not tracked</option>
                    {trackedMetrics.map((m) => <option key={m.id} value={m.name}>{m.name}</option>)}
                  </select>
                </div>
              </div>
            </form>
          )}
          {template.tasks.length === 0 && !addingTask && <div className="cb-empty">No tasks yet in this template.</div>}
      </div>
      {isAdmin && <div className="cb-template-detail-footer"><button type="button" className="cb-btn cb-btn-sm cb-btn-danger" aria-label="Delete template" onClick={() => onDeleteTemplate(template.id)}><Trash2 size={14} />Delete template</button></div>}
    </section>
  );
}

function resizeWorkspaceLogo(file) {
  return new Promise((resolve, reject) => {
    if (!file || !String(file.type || "").startsWith("image/")) return reject(new Error("Choose an image file."));
    if (file.size > 5 * 1024 * 1024) return reject(new Error("Choose an image smaller than 5 MB."));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read that image."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Could not open that image."));
      img.onload = () => {
        const max = 256;
        const scale = Math.min(max / img.width, max / img.height, 1);
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/webp", 0.88));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

const SETTINGS_CARD_STYLE = { marginBottom: 12 };
const SETTINGS_HEAD_STYLE = { padding: "10px 16px", minHeight: 0 };
const SETTINGS_BODY_STYLE = { padding: "12px 16px" };

function SettingsLoadingBlock({ rows = 3, minHeight = 96 }) {
  return (
    <div aria-hidden="true" style={{ minHeight, display: "grid", alignContent: "start", gap: 10, paddingTop: 2 }}>
      {Array.from({ length: rows }).map((_, index) => (
        <div
          key={index}
          style={{
            height: index === 0 ? 14 : 11,
            width: index === 0 ? "34%" : index % 2 ? "62%" : "48%",
            maxWidth: 420,
            borderRadius: 999,
            background: "var(--border)",
            opacity: 0.55,
          }}
        />
      ))}
    </div>
  );
}

function WorkspaceSettingsCard({ workspaces = [], activeWorkspaceId = "", onSwitchWorkspace, onWorkspaceCreated, canManageBranding = false, onBrandingUpdated, onPlatformResolved, realIsSuperAdmin = false, viewMode = "super_admin" }) {
  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId) || workspaces[0] || null;
  const [platformTenants, setPlatformTenants] = useState([]);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  const [platformChecked, setPlatformChecked] = useState(false);
  const [newWorkspaceName, setNewWorkspaceName] = useState("");
  const [newWorkspaceSlug, setNewWorkspaceSlug] = useState("");
  const [creatingWorkspace, setCreatingWorkspace] = useState(false);
  const [workspaceMessage, setWorkspaceMessage] = useState("");
  const [brandingBusy, setBrandingBusy] = useState(false);
  const [brandingMessage, setBrandingMessage] = useState("");

  // Demo/view mode is presentation-only. When a real Super Admin previews
  // ClockBook as Admin or Staff, do not expose the underlying Super Admin
  // tier in the workspace selector. The stored workspace role is unchanged.
  const displayedWorkspaceRole = (workspace) => {
    if (realIsSuperAdmin && workspace?.role === "super_admin") {
      if (viewMode === "member") return "Staff";
      if (viewMode === "admin") return "Admin";
    }
    return roleLabel(workspace?.role);
  };

  async function refreshPlatformTenants() {
    try {
      const rows = await api.getPlatformTenants();
      setPlatformTenants(rows || []);
      setIsPlatformAdmin(true);
    } catch (err) {
      if (err.status === 403) {
        setPlatformTenants([]);
        setIsPlatformAdmin(false);
      } else {
        setWorkspaceMessage(err.message || "Could not load platform workspaces");
      }
    } finally {
      setPlatformChecked(true);
    }
  }

  useEffect(() => {
    refreshPlatformTenants();
  }, []);

  useEffect(() => {
    if (platformChecked && onPlatformResolved) onPlatformResolved();
  }, [platformChecked, onPlatformResolved]);

  async function createWorkspace(e) {
    e.preventDefault();
    const name = newWorkspaceName.trim();
    if (!name || creatingWorkspace) return;
    setCreatingWorkspace(true);
    setWorkspaceMessage("");
    try {
      const created = await api.createPlatformTenant(name, newWorkspaceSlug.trim());
      setNewWorkspaceName("");
      setNewWorkspaceSlug("");
      await refreshPlatformTenants();
      if (onWorkspaceCreated) await onWorkspaceCreated(created);
      setWorkspaceMessage(`${created.name} created. It is now available in the workspace switcher.`);
    } catch (err) {
      setWorkspaceMessage(err.message || "Could not create workspace");
    } finally {
      setCreatingWorkspace(false);
    }
  }

  async function uploadWorkspaceLogo(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || brandingBusy) return;
    setBrandingBusy(true); setBrandingMessage("");
    try {
      const dataUrl = await resizeWorkspaceLogo(file);
      await api.updateWorkspaceBranding(dataUrl);
      setBrandingMessage("Company logo updated.");
      if (onBrandingUpdated) await onBrandingUpdated();
    } catch (err) {
      setBrandingMessage(err.message || "Could not update company logo");
    } finally { setBrandingBusy(false); }
  }

  async function removeWorkspaceLogo() {
    if (brandingBusy) return;
    setBrandingBusy(true); setBrandingMessage("");
    try {
      await api.updateWorkspaceBranding("");
      setBrandingMessage("Company logo removed.");
      if (onBrandingUpdated) await onBrandingUpdated();
    } catch (err) {
      setBrandingMessage(err.message || "Could not remove company logo");
    } finally { setBrandingBusy(false); }
  }

  return (
    <>
      <div className="cb-tmpl-card" style={SETTINGS_CARD_STYLE}>
        <div className="cb-tmpl-head" style={SETTINGS_HEAD_STYLE}>
          <div>
            <div className="cb-tmpl-field">Organisation</div>
            <div className="cb-tmpl-name">Workspace</div>
          </div>
        </div>
        <div style={{ ...SETTINGS_BODY_STYLE, minHeight: 0 }}>
          {activeWorkspace ? (
            <div style={{ display: "grid", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
                <WorkspaceLogo workspace={activeWorkspace} size={36} />
                <div>
                  <div style={{ fontSize: 15, fontWeight: 700 }}>{activeWorkspace.name}</div>
                  <div className="cb-hint" style={{ marginTop: 2 }}>Workspace ID: {activeWorkspace.id}</div>
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "end", justifyContent: "space-between", gap: 14, flexWrap: "wrap" }}>
                {canManageBranding && (
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", minWidth: 0, flex: "1 1 520px" }}>
                    <label className="cb-btn cb-btn-sm" style={{ cursor: brandingBusy ? "default" : "pointer" }}>
                      {brandingBusy ? "Updating..." : activeWorkspace.logo_data_url ? "Replace company logo" : "Upload company logo"}
                      <input type="file" accept="image/png,image/jpeg,image/webp" onChange={uploadWorkspaceLogo} disabled={brandingBusy} style={{ display: "none" }} />
                    </label>
                    {activeWorkspace.logo_data_url && <button type="button" className="cb-btn cb-btn-sm cb-btn-ghost" onClick={removeWorkspaceLogo} disabled={brandingBusy}>Remove logo</button>}
                    <span className="cb-hint">PNG, JPEG or WebP. ClockBook resizes it for the workspace switcher.</span>
                  </div>
                )}
                {workspaces.length > 1 && (
                  <div style={{ width: 340, maxWidth: "100%", flex: "0 1 340px" }}>
                    <label className="cb-label" style={{ display: "block", marginBottom: 4 }}>Switch workspace</label>
                    <select
                      className="cb-input"
                      value={activeWorkspaceId || ""}
                      onChange={(e) => onSwitchWorkspace && onSwitchWorkspace(e.target.value)}
                      style={{ width: "100%", minHeight: 36 }}
                    >
                      {workspaces.map((workspace) => (
                        <option key={workspace.id} value={workspace.id}>{workspace.name} · {displayedWorkspaceRole(workspace)}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
              {brandingMessage && <div className={brandingMessage.toLowerCase().includes("updated") || brandingMessage.toLowerCase().includes("removed") ? "cb-hint" : "cb-error"}>{brandingMessage}</div>}
            </div>
          ) : (
            <div className="cb-hint">Workspace information is unavailable.</div>
          )}
        </div>
      </div>

      {(!realIsSuperAdmin || viewMode === "super_admin") && (!platformChecked || isPlatformAdmin) && (
        <div className="cb-tmpl-card" style={SETTINGS_CARD_STYLE} aria-busy={!platformChecked ? "true" : undefined}>
          <div className="cb-tmpl-head" style={{ ...SETTINGS_HEAD_STYLE, minHeight: !platformChecked ? 50 : 0 }}>
            {!platformChecked ? (
              <div aria-hidden="true" style={{ width: "100%", display: "grid", gap: 8 }}>
                <div style={{ height: 11, width: 150, borderRadius: 999, background: "var(--border)", opacity: 0.55 }} />
                <div style={{ height: 16, width: 96, borderRadius: 999, background: "var(--border)", opacity: 0.55 }} />
              </div>
            ) : (
              <div>
                <div className="cb-tmpl-field">Platform administration</div>
                <div className="cb-tmpl-name">Workspaces</div>
              </div>
            )}
          </div>
          <div style={{ ...SETTINGS_BODY_STYLE, minHeight: !platformChecked ? 180 : 0 }}>
            {!platformChecked ? (
              <SettingsLoadingBlock rows={5} minHeight={198} />
            ) : (
              <>
            <div className="cb-hint" style={{ marginBottom: 9 }}>
              Create a separate company workspace. Each workspace has its own clients, tasks, staff, templates, settings and integrations.
            </div>
            <form onSubmit={createWorkspace} className="cb-settings-form-row cb-settings-workspace-form" style={{ maxWidth: 820 }}>
              <div>
                <label className="cb-label" style={{ display: "block", marginBottom: 6 }}>Workspace name</label>
                <input spellCheck={false} lang="en" className="cb-input" value={newWorkspaceName} onChange={(e) => setNewWorkspaceName(e.target.value)} placeholder="e.g. Test Company Ltd" />
              </div>
              <div>
                <label className="cb-label" style={{ display: "block", marginBottom: 6 }}>Slug <span className="cb-hint">(optional)</span></label>
                <input spellCheck={false} lang="en" className="cb-input" value={newWorkspaceSlug} onChange={(e) => setNewWorkspaceSlug(e.target.value)} placeholder="test-company" />
              </div>
              <button type="submit" className="cb-btn cb-btn-primary" style={{ minHeight: 40, whiteSpace: "nowrap" }} disabled={creatingWorkspace || !newWorkspaceName.trim()}>
                {creatingWorkspace ? "Creating..." : "Create workspace"}
              </button>
            </form>
            {workspaceMessage && <div className="cb-hint" style={{ marginTop: 10 }}>{workspaceMessage}</div>}
            {platformTenants.length > 0 && (
              <div style={{ marginTop: 12, borderTop: "1px solid var(--border)", paddingTop: 10 }}>
                <div className="cb-label" style={{ marginBottom: 7 }}>Platform workspaces</div>
                <div style={{ maxWidth: 680, border: "1px solid var(--border)", borderRadius: 8, overflow: "hidden", background: "var(--paper)" }}>
                  <div aria-hidden="true" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, min(35%,190px))", gap: 16, padding: "7px 12px", background: "var(--surface)", color: "var(--ink-faint)", fontSize: 10.5, fontWeight: 700, letterSpacing: ".04em", textTransform: "uppercase", borderBottom: "1px solid var(--border)" }}>
                    <span>Workspace</span><span>Slug</span>
                  </div>
                  {platformTenants.map((tenant, index) => {
                    const workspace = workspaces.find((row) => row.id === tenant.id) || tenant;
                    return (
                      <div key={tenant.id} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, min(35%,190px))", alignItems: "center", gap: 16, padding: "8px 12px", borderTop: index === 0 ? "none" : "1px solid var(--border)" }}>
                        <span style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0 }}>
                          <WorkspaceLogo workspace={workspace} size={28} />
                          <span style={{ fontWeight: 650, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{tenant.name}</span>
                        </span>
                        <span className="cb-hint" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{tenant.slug}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function LearningTextBlock({ text, compact = false }) {
  const [expanded, setExpanded] = useState(false);
  const value = String(text || "");
  const isLong = value.length > (compact ? 360 : 240) || value.split(/\r?\n/).length > (compact ? 6 : 4);
  const lineClamp = compact ? 6 : 4;
  return (
    <div style={{ minWidth: 0 }}>
      <div
        style={{
          lineHeight: compact ? 1.55 : 1.45,
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
          wordBreak: "break-word",
          ...(isLong && !expanded ? {
            display: "-webkit-box",
            WebkitBoxOrient: "vertical",
            WebkitLineClamp: lineClamp,
            overflow: "hidden",
          } : {}),
        }}
      >
        {value}
      </div>
      {isLong && (
        <button
          type="button"
          className="cb-btn cb-btn-sm"
          style={{ marginTop: compact ? 7 : 5, padding: "4px 8px" }}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}

function LearningDevelopmentView({ currentUser, members, categories }) {
  const isManager = isAdminRole(currentUser.role);
  const [mode, setMode] = useState("library");
  const [keyword, setKeyword] = useState("");
  const [category, setCategory] = useState("");
  const [letter, setLetter] = useState("");
  const [libraryRows, setLibraryRows] = useState([]);
  const [libraryBusy, setLibraryBusy] = useState(false);
  const [libraryError, setLibraryError] = useState("");
  const libraryActivated = !!(keyword.trim() || category || letter);

  const loadLibrary = useCallback(async () => {
    if (!libraryActivated) { setLibraryRows([]); setLibraryError(""); return; }
    setLibraryBusy(true); setLibraryError("");
    try { setLibraryRows(await api.getLearningLibrary(keyword.trim(), category, letter)); }
    catch (err) { setLibraryError(err.message || "Could not load the knowledge library"); }
    finally { setLibraryBusy(false); }
  }, [keyword, category, letter, libraryActivated]);

  useEffect(() => { const t = setTimeout(loadLibrary, 180); return () => clearTimeout(t); }, [loadLibrary]);

  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [personId, setPersonId] = useState("");
  const [reportCategory, setReportCategory] = useState("");
  const [reportKeyword, setReportKeyword] = useState("");
  const [reportRows, setReportRows] = useState([]);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState("");
  const [editingLearningRecordId, setEditingLearningRecordId] = useState(null);
  const [editingLearningRecordCategory, setEditingLearningRecordCategory] = useState("");
  const [savingLearningRecordId, setSavingLearningRecordId] = useState(null);

  const managerMembers = useMemo(() => {
    if (currentUser.role === "super_admin") return members;
    const canSeeSuperAdmins = hasAdditionalPermission(currentUser, ACCESS_PERMISSION.MANAGE_SUPER_ADMINS);
    return members.filter((m) => (canSeeSuperAdmins || m.role !== "super_admin") && (m.role === "super_admin" || !currentUser.pod_id || m.pod_id === currentUser.pod_id));
  }, [members, currentUser]);

  const loadReport = useCallback(async () => {
    if (!isManager || mode !== "management") return;
    setReportBusy(true); setReportError("");
    try { setReportRows(await api.getLearningReport(dateFrom, dateTo, personId, reportCategory, reportKeyword.trim())); }
    catch (err) { setReportError(err.message || "Could not load the L&D report"); }
    finally { setReportBusy(false); }
  }, [isManager, mode, dateFrom, dateTo, personId, reportCategory, reportKeyword]);

  useEffect(() => { const t = setTimeout(loadReport, 180); return () => clearTimeout(t); }, [loadReport]);

  const byPerson = useMemo(() => {
    const map = new Map();
    for (const row of reportRows) map.set(row.member_name, (map.get(row.member_name) || 0) + Number(row.duration_seconds || 0));
    return Array.from(map.entries()).map(([name, seconds]) => ({ name, seconds })).sort((a, b) => b.seconds - a.seconds);
  }, [reportRows]);
  const byCategory = useMemo(() => {
    const map = new Map();
    for (const row of reportRows) map.set(row.category, (map.get(row.category) || 0) + Number(row.duration_seconds || 0));
    return Array.from(map.entries()).map(([name, seconds]) => ({ name, seconds })).sort((a, b) => b.seconds - a.seconds);
  }, [reportRows]);
  const totalSeconds = reportRows.reduce((sum, row) => sum + Number(row.duration_seconds || 0), 0);
  const maxPerson = Math.max(1, ...byPerson.map((r) => r.seconds));
  const maxCategory = Math.max(1, ...byCategory.map((r) => r.seconds));

  async function saveLearningRecordCategory(record) {
    const nextCategory = editingLearningRecordCategory.trim();
    if (!nextCategory || savingLearningRecordId) return;
    if (nextCategory === record.category) {
      setEditingLearningRecordId(null);
      setEditingLearningRecordCategory("");
      return;
    }
    setSavingLearningRecordId(record.id);
    setReportError("");
    try {
      const updated = await api.updateLearningReportCategory(record.id, nextCategory);
      setReportRows((previous) => previous
        .map((row) => row.id === updated.id ? updated : row)
        .filter((row) => !reportCategory || String(row.category || "").toLowerCase() === reportCategory.toLowerCase()));
      setEditingLearningRecordId(null);
      setEditingLearningRecordCategory("");
    } catch (err) {
      setReportError(err.message || "Could not update the L&D category");
    } finally {
      setSavingLearningRecordId(null);
    }
  }

  function ReferenceLinks({ items }) {
    if (!items?.length) return <span style={{ color: "var(--ink-faint)" }}>—</span>;
    return <div style={{ display: "grid", gap: 3 }}>{items.map((ref, i) => <a key={`${ref.url}-${i}`} href={ref.url} target="_blank" rel="noreferrer" style={{ color: "var(--green)", textDecoration: "none", display: "inline-flex", gap: 4, alignItems: "flex-start", maxWidth: "100%", overflowWrap: "anywhere", wordBreak: "break-word" }}><ExternalLink size={11} />{ref.title || ref.url}</a>)}</div>;
  }

  return (
    <div>
      <div className="cb-page-head" style={{ marginBottom: 14 }}>
        <div>
          <div className="cb-page-title cb-serif">Learning & Development</div>
          <div className="cb-page-sub">Find who has already learned about a subject, or review L&D activity if you manage the team.</div>
        </div>
      </div>
      {isManager && <div style={{ marginBottom: 16 }}>
        <StableSaaSTabs
          value={mode}
          onChange={setMode}
          ariaLabel="Learning & Development view"
          options={[
            { value: "library", label: "Staff Knowledge Library" },
            { value: "management", label: "Management L&D Report" },
          ]}
        />
      </div>}

      {mode === "library" && <>
        <div style={{ border: "1px solid var(--line)", borderRadius: 10, background: "var(--paper)", padding: 14, marginBottom: 16 }}>
          <div className="cb-learning-library-filters">
            <div><div className="cb-label">Keyword search</div><div style={{ position: "relative" }}><Search size={15} style={{ position: "absolute", left: 11, top: 11, color: "var(--ink-faint)" }} /><input spellCheck={false} lang="en" className="cb-input" style={{ paddingLeft: 34 }} value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="Search topic or what was learned..." /></div></div>
            <div><div className="cb-label">Major Category</div><select className="cb-select" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All categories</option>{categories.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}</select></div>
          </div>
          <div style={{ marginTop: 12 }}>
            <div className="cb-label" style={{ marginBottom: 6 }}>Browse A-Z</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
              {"ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((ch) => <button key={ch} className={`cb-btn cb-btn-sm ${letter === ch ? "cb-btn-primary" : ""}`} style={{ minWidth: 32, justifyContent: "center", padding: "5px 7px" }} onClick={() => setLetter(letter === ch ? "" : ch)}>{ch}</button>)}
            </div>
          </div>
        </div>
        {!libraryActivated ? <div className="cb-empty" style={{ padding: "34px 18px" }}><BookOpen size={24} style={{ marginBottom: 8, color: "var(--green)" }} /><div style={{ fontWeight: 700, marginBottom: 4 }}>Search the knowledge library</div><div>Enter a keyword, choose a Major Category, or browse by letter. Records are not shown until you search.</div></div>
        : libraryBusy ? <TableSkeleton rows={4} />
        : libraryError ? <div className="cb-empty">{libraryError}</div>
        : libraryRows.length === 0 ? <div className="cb-empty">No learning records matched that search.</div>
        : <div style={{ display: "grid", gap: 12 }}>{libraryRows.map((person) => <div key={person.member_id} style={{ border: "1px solid var(--line)", borderRadius: 10, background: "var(--paper)", overflow: "hidden" }}>
            <div style={{ padding: "12px 14px", borderBottom: "1px solid var(--line)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, background: "var(--paper-soft)" }}>
              <div><div style={{ fontSize: 17, fontWeight: 800 }}>{person.member_name}</div><div className="cb-hint">{person.relevant_count} relevant learning record{person.relevant_count === 1 ? "" : "s"}</div></div>
              <div style={{ display: "flex", alignItems: "center", gap: 9, padding: "8px 11px", border: "1px solid rgba(36, 92, 67, 0.22)", borderRadius: 8, background: "rgba(36, 92, 67, 0.07)", color: "var(--ink)", maxWidth: 390 }}>
                <HelpCircle size={16} style={{ color: "var(--green)", flex: "0 0 auto" }} />
                <div style={{ lineHeight: 1.35 }}><strong style={{ fontWeight: 750 }}>Check with this person first.</strong> <span style={{ color: "var(--ink-soft)" }}>Ask whether their experience matches what you need.</span></div>
              </div>
            </div>
            <div>{person.records.map((record, i) => <div key={`${record.topic}-${record.learned_at}-${i}`} style={{ padding: "13px 14px", borderBottom: i < person.records.length - 1 ? "1px solid var(--line)" : "none" }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 9, flexWrap: "wrap" }}><div style={{ fontWeight: 750, fontSize: 15 }}>{record.topic}</div><span style={{ fontSize: 11, padding: "2px 7px", border: "1px solid var(--line)", borderRadius: 999, color: "var(--ink-soft)" }}>{record.category}</span></div>
              <div style={{ marginTop: 6, maxWidth: 980, minWidth: 0 }}><LearningTextBlock text={record.what_i_learned} /></div>
            </div>)}</div>
          </div>)}</div>}
      </>}

      {mode === "management" && isManager && <>
        <div style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 14, background: "var(--paper)", marginBottom: 14 }}>
          <div className="cb-learning-report-filters">
            <div><div className="cb-label">From</div><input className="cb-input" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} /></div>
            <div><div className="cb-label">To</div><input className="cb-input" type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} /></div>
            <div><div className="cb-label">Person</div><SearchableSelect options={managerMembers} value={personId} onChange={setPersonId} placeholder="All people" getLabel={(m) => m.name} allowClear clearLabel="All people" /></div>
            <div><div className="cb-label">Category</div><select className="cb-select" value={reportCategory} onChange={(e) => setReportCategory(e.target.value)}><option value="">All categories</option>{categories.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}</select></div>
            <div><div className="cb-label">Keyword</div><input spellCheck={false} lang="en" className="cb-input" value={reportKeyword} onChange={(e) => setReportKeyword(e.target.value)} placeholder="Topic or learning..." /></div>
          </div>
        </div>
        {reportError ? <div className="cb-empty">{reportError}</div> : reportBusy ? <TableSkeleton rows={5} /> : <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 10, marginBottom: 14 }}>
            {[['L&D records', reportRows.length], ['L&D hours', formatHM(totalSeconds)], ['People learning', new Set(reportRows.map((r) => r.member_id)).size]].map(([label, value]) => <div key={label} style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 13, background: "var(--paper)" }}><div className="cb-hint">{label}</div><div style={{ fontSize: 22, fontWeight: 800, marginTop: 3 }}>{value}</div></div>)}
          </div>
          {reportRows.length > 0 && <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 16 }}>
            <div style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 14, background: "var(--paper)" }}><div className="cb-group-title" style={{ marginBottom: 10 }}>L&D hours by person</div>{byPerson.map((r) => <div key={r.name} style={{ display: "grid", gridTemplateColumns: "minmax(120px,.8fr) 1.5fr 72px", gap: 8, alignItems: "center", marginBottom: 8 }}><span>{r.name}</span><div style={{ height: 8, background: "var(--paper-soft)", borderRadius: 999, overflow: "hidden" }}><div style={{ width: `${Math.max(3, r.seconds / maxPerson * 100)}%`, height: "100%", background: "var(--green)" }} /></div><span className="cb-mono" style={{ textAlign: "right" }}>{formatHM(r.seconds)}</span></div>)}</div>
            <div style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 14, background: "var(--paper)" }}><div className="cb-group-title" style={{ marginBottom: 10 }}>L&D hours by category</div>{byCategory.map((r) => <div key={r.name} style={{ display: "grid", gridTemplateColumns: "minmax(140px,1fr) 1.4fr 72px", gap: 8, alignItems: "center", marginBottom: 8 }}><span>{r.name}</span><div style={{ height: 8, background: "var(--paper-soft)", borderRadius: 999, overflow: "hidden" }}><div style={{ width: `${Math.max(3, r.seconds / maxCategory * 100)}%`, height: "100%", background: "var(--green)" }} /></div><span className="cb-mono" style={{ textAlign: "right" }}>{formatHM(r.seconds)}</span></div>)}</div>
          </div>}
          <div className="cb-table-wrap">
            <table className="cb-table" style={{ tableLayout: "fixed", minWidth: 1430, width: "100%" }}>
              <colgroup>
                <col style={{ width: 120 }} />
                <col style={{ width: 90 }} />
                <col style={{ width: 90 }} />
                <col style={{ width: 210 }} />
                <col style={{ width: 150 }} />
                <col style={{ width: 430 }} />
                <col style={{ width: 160 }} />
                <col style={{ width: 180 }} />
              </colgroup>
              <thead><tr><th>Person</th><th>Date</th><th className="num">Duration</th><th>Category</th><th>Topic</th><th>What I Learned</th><th>TDM references</th><th>Article references</th></tr></thead>
              <tbody>{reportRows.length === 0 ? <tr><td colSpan={8}><div className="cb-empty">No L&D records match these filters.</div></td></tr> : reportRows.map((r) => <tr key={r.id}>
                <td style={{ fontWeight: 650, overflowWrap: "anywhere" }}>{r.member_name}</td>
                <td>{formatDate(r.learned_at)}</td>
                <td className="num cb-mono">{formatHM(r.duration_seconds)}</td>
                <td style={{ whiteSpace: "normal", overflowWrap: "anywhere", verticalAlign: "top" }}>
                  {editingLearningRecordId === r.id ? <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 26px 26px", alignItems: "center", gap: 4, width: "100%", minWidth: 0 }}>
                    <select
                      className="cb-select"
                      value={editingLearningRecordCategory}
                      onChange={(e) => setEditingLearningRecordCategory(e.target.value)}
                      disabled={savingLearningRecordId === r.id}
                      title={editingLearningRecordCategory}
                      style={{ width: "100%", minWidth: 0, height: 30, padding: "4px 26px 4px 7px", fontSize: 12 }}
                    >
                      {!categories.some((c) => c.name === r.category) && <option value={r.category}>{r.category} (current)</option>}
                      {categories.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
                    </select>
                    <button
                      type="button"
                      className="cb-icon-btn"
                      title="Save category"
                      aria-label="Save category"
                      disabled={savingLearningRecordId === r.id || !editingLearningRecordCategory.trim()}
                      onClick={() => saveLearningRecordCategory(r)}
                      style={{ width: 26, height: 26, minWidth: 26, padding: 0, display: "inline-flex", alignItems: "center", justifyContent: "center" }}
                    ><Check size={12} /></button>
                    <button
                      type="button"
                      className="cb-icon-btn"
                      title="Cancel"
                      aria-label="Cancel category edit"
                      disabled={savingLearningRecordId === r.id}
                      onClick={() => { setEditingLearningRecordId(null); setEditingLearningRecordCategory(""); }}
                      style={{ width: 26, height: 26, minWidth: 26, padding: 0, display: "inline-flex", alignItems: "center", justifyContent: "center" }}
                    ><X size={12} /></button>
                  </div> : <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 26px", alignItems: "start", gap: 5, width: "100%", minWidth: 0 }}>
                    <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{r.category}</span>
                    <button
                      type="button"
                      className="cb-icon-btn"
                      title="Edit category only"
                      aria-label={`Edit category for ${r.member_name}`}
                      onClick={() => { setEditingLearningRecordId(r.id); setEditingLearningRecordCategory(r.category); }}
                      style={{ width: 26, height: 26, minWidth: 26, padding: 0, display: "inline-flex", alignItems: "center", justifyContent: "center" }}
                    ><Edit3 size={12} /></button>
                  </div>}
                </td>
                <td style={{ whiteSpace: "normal", overflowWrap: "anywhere" }}>{r.topic}</td>
                <td style={{ verticalAlign: "top", whiteSpace: "normal", overflowWrap: "anywhere" }}><LearningTextBlock text={r.what_i_learned} compact /></td>
                <td style={{ verticalAlign: "top", whiteSpace: "normal", overflowWrap: "anywhere" }}><ReferenceLinks items={r.tdm_references} /></td>
                <td style={{ verticalAlign: "top", whiteSpace: "normal", overflowWrap: "anywhere" }}><ReferenceLinks items={r.article_references} /></td>
              </tr>)}</tbody>
            </table>
          </div>
        </>}
      </>}
    </div>
  );
}


function KarbonWorkTypeRules({ templates, pageScope = "" }) {
  const [rules, setRules] = useState([]);
  const [mappingsOpen, setMappingsOpen] = useState(() => pageScope ? readNavigation(pageScope).mappingsOpen : false);
  const [savedCount, setSavedCount] = useState(0);
  const [revision, setRevision] = useState(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [workTypes, setWorkTypes] = useState([]);
  const [catalogueBusy, setCatalogueBusy] = useState(false);
  const [catalogueError, setCatalogueError] = useState("");
  const normalizeRules = entries => entries.map(r => ({work_type:r.work_type,mode:r.mode,template_ids:r.template_ids || (r.template_id ? [r.template_id] : [])}));
  const catalogueAlive = useRef(false);
  const mappingFormRef = useRef(null);
  useEffect(() => { if (pageScope) saveNavigation(pageScope, {mappingsOpen}); }, [pageScope, mappingsOpen]);
  useEffect(() => {
    function closeOutside(event) {
      mappingFormRef.current?.querySelectorAll("details.cb-mapping-picker[open]").forEach(picker => {
        if (!picker.contains(event.target)) picker.open = false;
      });
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, []);
  async function loadCatalogue(refresh = false) {
    setCatalogueBusy(true); setCatalogueError("");
    try {
      const data = await api.getKarbonWorkTypes(refresh);
      if (catalogueAlive.current) setWorkTypes(data.work_types);
    } catch (err) {
      if (catalogueAlive.current) { setCatalogueError(err.message || "Could not load Karbon work types."); }
    } finally { if (catalogueAlive.current) setCatalogueBusy(false); }
  }
  useEffect(() => {
    catalogueAlive.current = true; loadCatalogue();
    return () => { catalogueAlive.current = false; };
  }, []);
  useEffect(() => {
    let alive = true;
    api.getKarbonWorkTypeRules().then(r => { if (alive) { setRules(normalizeRules(r.rules)); setSavedCount(r.rules.length); setRevision(r.revision); } })
      .catch(err => { if (alive) setMessage(err.message || "Could not load work type mappings."); });
    return () => { alive = false; };
  }, []);
  const edit = (i, changes) => setRules(prev => prev.map((r, j) => i === j ? {...r, ...changes} : r));
  async function save(e) {
    e.preventDefault();
    if (!revision || busy) return;
    setBusy(true); setMessage("");
    try {
      const result = await api.saveKarbonWorkTypeRules(rules, revision);
      setRules(normalizeRules(result.rules)); setSavedCount(result.rules.length); setRevision(result.revision); setMessage("Work type mappings saved.");
    } catch (err) { setMessage(err.message || "Could not save mappings."); }
    finally { setBusy(false); }
  }
  return <div style={{marginTop: 18, maxWidth: 1000}}>
    <div className="cb-tmpl-name">Karbon work type mapping</div>
    <div className="cb-hint" style={{margin: "6px 0 10px"}}>Select a work type retrieved from Karbon. Select one or more allowed ClockBook templates for each work type. Employees choose one mapped template per work item. Mandatory requires a mapped template; Suggested also allows Custom. Unmapped work types are unrestricted.</div>
    <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,marginBottom:10,flexWrap:"wrap"}}>
      <span className="cb-hint" role="status">{catalogueBusy ? "Loading Karbon work types…" : catalogueError || (workTypes.length ? `${workTypes.length} saved Karbon work types` : "No saved work types. Click Refresh work types to retrieve them.")}</span>
      <button type="button" className="cb-btn cb-btn-sm" disabled={catalogueBusy || busy} onClick={() => loadCatalogue(true)}>Refresh work types</button>
    </div>
    <div style={{border:"1px solid var(--line)",borderRadius:9,padding:12}}>
      <button type="button" aria-expanded={mappingsOpen} onClick={() => setMappingsOpen(open => !open)} style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,width:"100%",border:0,background:"transparent",color:"inherit",textAlign:"left",padding:0,cursor:"pointer"}}>
        <span><span className="cb-label" style={{fontWeight:600}}>Saved mappings ({savedCount})</span><span className="cb-hint" style={{display:"block",marginTop:3}}>Manage work type and template associations</span></span>
        <span className="cb-hint" aria-hidden="true">{mappingsOpen ? "Hide mappings ▴" : "Show mappings ▾"}</span>
      </button>
    <form ref={mappingFormRef} onSubmit={save} hidden={!mappingsOpen} style={{marginTop:12}}>
      {rules.map((rule, i) => <div key={i} className="cb-mapping-row">
        <select className="cb-select" style={{minWidth:0}} aria-label="Karbon work type" title={rule.work_type} value={rule.work_type} required disabled={busy || catalogueBusy} onChange={e => edit(i, {work_type: e.target.value})}>
          <option value="">Select Karbon work type</option>
          {rule.work_type && !workTypes.includes(rule.work_type) && <option value={rule.work_type}>{rule.work_type} (saved mapping)</option>}
          {workTypes.map(name => <option key={name} value={name} disabled={rules.some((r,j) => j !== i && r.work_type.toLowerCase() === name.toLowerCase())}>{name}</option>)}
        </select>
        <details className="cb-mapping-picker" onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); event.currentTarget.open = false; event.currentTarget.querySelector("summary")?.focus(); } }}>
          <summary className="cb-input cb-mapping-trigger" aria-label={"Select allowed ClockBook templates for " + (rule.work_type || "work type")} title={rule.template_ids.map(id=>templates.find(t=>t.id===id)?.name || "Unavailable template").join(", ")}>
            <span>{rule.template_ids.length === 0 ? "Select templates" : rule.template_ids.length === 1 ? templates.find(t=>t.id===rule.template_ids[0])?.name || "Unavailable template" : `${rule.template_ids.length} templates selected`}</span><span className="cb-mapping-chevron" aria-hidden="true"/>
          </summary>
          <div className="cb-mapping-popover"><fieldset disabled={busy} className="cb-mapping-options">
            <legend className="cb-hint">Allowed templates (select up to 20)</legend>
            {rule.template_ids.filter(id=>!templates.some(t=>t.id===id)).map(id=><label key={id} style={{display:"flex",gap:6,alignItems:"center",padding:"4px 0"}}><input type="checkbox" checked onChange={()=>edit(i,{template_ids:rule.template_ids.filter(x=>x!==id)})}/> Unavailable template (remove)</label>)}
            {templates.map(t=><label key={t.id} style={{display:"flex",gap:6,alignItems:"flex-start",padding:"4px 0",overflowWrap:"anywhere",fontSize:12}}><input type="checkbox" checked={rule.template_ids.includes(t.id)} disabled={!rule.template_ids.includes(t.id) && (rule.template_ids.length>=20 || !t.tasks?.length)} onChange={()=>edit(i,{template_ids:rule.template_ids.includes(t.id)?rule.template_ids.filter(x=>x!==t.id):[...rule.template_ids,t.id]})}/><span>{t.name} ({t.field}){!t.tasks?.length?" · empty":""}</span></label>)}
            {!templates.length&&<span className="cb-hint">No templates available.</span>}
          </fieldset></div>
        </details>
        <select className="cb-select" aria-label="Template rule" value={rule.mode} disabled={busy} onChange={e => edit(i, {mode: e.target.value})}>
          <option value="mandatory">Mandatory</option><option value="suggested">Suggested</option>
        </select>
        <button type="button" className="cb-btn cb-btn-sm cb-mapping-remove" disabled={busy} onClick={() => setRules(prev => prev.filter((_, j) => i !== j))}>Remove</button>
      </div>)}
      <div style={{display: "flex", gap: 8, flexWrap: "wrap"}}>
        <button type="button" className="cb-btn" disabled={!revision || busy || catalogueBusy || !workTypes.length || rules.length >= 100} onClick={() => setRules(prev => [...prev, {work_type: "", template_ids: [], mode: "mandatory"}])}>Add mapping</button>
        <button type="submit" className="cb-btn cb-btn-primary" disabled={!revision || busy || rules.some(r => !r.work_type || !r.template_ids.length || r.template_ids.some(id=>!templates.some(t=>t.id===id && t.tasks?.length)))}>{busy ? "Saving..." : "Save mappings"}</button>
      </div>
    </form>
    </div>
    {message && <div role="status" className="cb-hint" style={{marginTop: 6}}>{message}</div>}
  </div>;
}

function SettingsView({
  templates = [], roles, taskTypes, trackedMetrics, learningCategories = [], onAddRole, onDeleteRole, onAddTaskType, onUpdateTaskTypeBilling, onUpdateTaskTypePeriod, onDeleteTaskType,
  onAddTrackedMetric, onDeleteTrackedMetric, onAddLearningCategory, onUpdateLearningCategory, pods, isSuperAdmin, onAddPod, onDeletePod,
  members = [], currentUser = null, onChangeInsightsPermission, onChangeAdditionalPermissions,
  realIsSuperAdmin = false, viewMode = "super_admin", onViewModeChange, effectiveIsAdmin = false, showDemoModeControls = true,
  demoAdminPermissions = [], onChangeDemoAdminPermissions = null,
  workspaces = [], activeWorkspaceId = "", onSwitchWorkspace, onWorkspaceCreated, onBrandingUpdated, integrationStatus = {}, onIntegrationChanged,
  onTestForgottenRecovery = null, onPreviewBirthday = null, onPreviewSeasonal = null,
}) {
  const [newRole, setNewRole] = useState("");
  const [newPod, setNewPod] = useState("");
  const [newTaskType, setNewTaskType] = useState("");
  const [newTaskTypeBillable, setNewTaskTypeBillable] = useState(false);
  const [newMetric, setNewMetric] = useState("");
  const [newLearningCategory, setNewLearningCategory] = useState("");
  const [managedLearningCategories, setManagedLearningCategories] = useState([]);
  const [editingLearningCategoryId, setEditingLearningCategoryId] = useState(null);
  const [editingLearningCategoryName, setEditingLearningCategoryName] = useState("");
  const [scanResults, setScanResults] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [repairingId, setRepairingId] = useState(null);
  const [repairResults, setRepairResults] = useState({});
  const [error, setError] = useState("");
  const [inactivityAuditEnabled, setInactivityAuditEnabled] = useState(null);
  const [savingInactivityAudit, setSavingInactivityAudit] = useState(false);
  const [karbonIntegration, setKarbonIntegration] = useState(null);
  const [karbonApplicationId, setKarbonApplicationId] = useState("");
  const [karbonAccessKey, setKarbonAccessKey] = useState("");
  const [savingKarbon, setSavingKarbon] = useState(false);
  const [testingKarbon, setTestingKarbon] = useState(false);
  const [karbonMessage, setKarbonMessage] = useState("");
  const [calamariIntegration, setCalamariIntegration] = useState(null);
  const [calamariTenant, setCalamariTenant] = useState("");
  const [calamariApiKey, setCalamariApiKey] = useState("");
  const [savingCalamari, setSavingCalamari] = useState(false);
  const [testingCalamari, setTestingCalamari] = useState(false);
  const [calamariMessage, setCalamariMessage] = useState("");
  const [permissionSearch, setPermissionSearch] = useState("");
  const [permissionMemberId, setPermissionMemberId] = useState("");
  const [permissionListOpen, setPermissionListOpen] = useState(false);
  const [delegationExclusions, setDelegationExclusions] = useState([]);
  const [delegationDefaults, setDelegationDefaults] = useState([]);
  const [delegationExclusionsLoaded, setDelegationExclusionsLoaded] = useState(false);
  const [savingDelegationExclusions, setSavingDelegationExclusions] = useState(false);
  const [delegationMessage, setDelegationMessage] = useState("");
  const [platformSettingsReady, setPlatformSettingsReady] = useState(false);

  const canManagePods = isSuperAdmin || hasAdditionalPermission(currentUser, ACCESS_PERMISSION.MANAGE_PODS);
  const canManageLearningCategories = isSuperAdmin || hasAdditionalPermission(currentUser, ACCESS_PERMISSION.MANAGE_LEARNING_CATEGORIES);
  const canManageDelegationExclusions = isSuperAdmin || hasAdditionalPermission(currentUser, ACCESS_PERMISSION.MANAGE_DELEGATION_EXCLUSIONS);
  const canManageBranding = isSuperAdmin || hasAdditionalPermission(currentUser, ACCESS_PERMISSION.MANAGE_WORKSPACE_BRANDING);
  const canManageIntegrations = isSuperAdmin || hasAdditionalPermission(currentUser, ACCESS_PERMISSION.MANAGE_INTEGRATIONS);
  const demoMcpAdmin = realIsSuperAdmin && viewMode === "admin";
  const demoKarbonPlannerAdmin = realIsSuperAdmin && viewMode === "admin";
  const canManageMcpAccess = (realIsSuperAdmin && viewMode === "super_admin") || (currentUser?.role === "admin" && hasAdditionalPermission(currentUser, ACCESS_PERMISSION.MANAGE_MCP_ACCESS));
  const canManageRecoveryNotifications = (realIsSuperAdmin && viewMode === "super_admin") || (currentUser?.role === "admin" && hasAdditionalPermission(currentUser, ACCESS_PERMISSION.MANAGE_RECOVERY_NOTIFICATIONS));
  const canManageKarbonPlanner = isSuperAdmin || (currentUser?.role === "admin" && hasAdditionalPermission(currentUser, ACCESS_PERMISSION.MANAGE_KARBON_PLANNER));
  const canManageAuditRecording = isSuperAdmin || hasAdditionalPermission(currentUser, ACCESS_PERMISSION.MANAGE_AUDIT_RECORDING);

  useEffect(() => {
    if (!canManageLearningCategories) {
      setManagedLearningCategories([]);
      return;
    }
    let alive = true;
    api.getLearningCategories(true)
      .then((rows) => { if (alive) setManagedLearningCategories(rows); })
      .catch((err) => { if (alive) setError(err.message || "Could not load learning categories"); });
    return () => { alive = false; };
  }, [canManageLearningCategories]);

  useEffect(() => {
    if (!canManageIntegrations) return;
    let alive = true;
    api.getKarbonIntegration()
      .then((r) => { if (alive) setKarbonIntegration(r); })
      .catch((err) => { if (alive) setKarbonMessage(err.message); });
    api.getCalamariIntegration()
      .then((r) => { if (alive) { setCalamariIntegration(r); if (r?.tenant) setCalamariTenant(r.tenant); } })
      .catch((err) => { if (alive) setCalamariMessage(err.message); });
    return () => { alive = false; };
  }, [canManageIntegrations]);

  useEffect(() => {
    if (!canManageDelegationExclusions) {
      setDelegationExclusionsLoaded(false);
      return;
    }
    let alive = true;
    setDelegationExclusionsLoaded(false);
    api.getDelegationSuggestionExclusions()
      .then((result) => {
        if (!alive) return;
        setDelegationExclusions(Array.isArray(result?.exclusions) ? result.exclusions : []);
        setDelegationDefaults(Array.isArray(result?.defaults) ? result.defaults : []);
        setDelegationExclusionsLoaded(true);
      })
      .catch((err) => {
        if (!alive) return;
        setDelegationMessage(err.message || "Could not load delegation exclusions");
        setDelegationExclusionsLoaded(true);
      });
    return () => { alive = false; };
  }, [canManageDelegationExclusions, activeWorkspaceId]);

  useEffect(() => {
    if (!canManageAuditRecording && !hasAdditionalPermission(currentUser, ACCESS_PERMISSION.REPORT_AUDIT)) return;
    let alive = true;
    api.getInactivityAuditStatus()
      .then((r) => { if (alive) setInactivityAuditEnabled(!!r.enabled); })
      .catch((err) => {
        if (alive) {
          setInactivityAuditEnabled(false);
          setError(err.message);
        }
      });
    return () => { alive = false; };
  }, [canManageAuditRecording, currentUser]);

  async function saveKarbonIntegration(e) {
    e.preventDefault();
    if (!karbonApplicationId.trim() || !karbonAccessKey.trim() || savingKarbon) return;
    setSavingKarbon(true);
    setKarbonMessage("");
    try {
      const result = await api.saveKarbonIntegration(karbonApplicationId.trim(), karbonAccessKey.trim(), karbonIntegration?.version ?? null);
      setKarbonIntegration(result);
      setKarbonApplicationId("");
      setKarbonAccessKey("");
      setKarbonMessage("Karbon connected successfully.");
      if (onIntegrationChanged) await onIntegrationChanged();
    } catch (err) {
      setKarbonMessage(err.message);
    } finally {
      setSavingKarbon(false);
    }
  }

  async function testKarbonIntegration() {
    if (testingKarbon) return;
    setTestingKarbon(true);
    setKarbonMessage("");
    try {
      await api.testKarbonIntegration();
      setKarbonMessage("Connection successful.");
    } catch (err) {
      setKarbonMessage(err.message);
    } finally {
      setTestingKarbon(false);
    }
  }

  async function disconnectKarbonIntegration() {
    if (!window.confirm("Disconnect Karbon from ClockBook?")) return;
    setSavingKarbon(true);
    setKarbonMessage("");
    try {
      const result = await api.disconnectKarbonIntegration(karbonIntegration?.version ?? null);
      setKarbonIntegration(result);
      setKarbonApplicationId("");
      setKarbonAccessKey("");
      setKarbonMessage("Karbon disconnected.");
      if (onIntegrationChanged) await onIntegrationChanged();
    } catch (err) {
      setKarbonMessage(err.message);
    } finally {
      setSavingKarbon(false);
    }
  }

  async function saveCalamariIntegration(e) {
    e.preventDefault();
    if (!calamariTenant.trim() || !calamariApiKey.trim() || savingCalamari) return;
    setSavingCalamari(true);
    setCalamariMessage("");
    try {
      const result = await api.saveCalamariIntegration(calamariTenant.trim(), calamariApiKey.trim(), calamariIntegration?.version ?? null);
      setCalamariIntegration(result);
      setCalamariTenant(result.tenant || calamariTenant.trim());
      setCalamariApiKey("");
      setCalamariMessage("Calamari connected successfully.");
      if (onIntegrationChanged) await onIntegrationChanged();
    } catch (err) {
      setCalamariMessage(err.message);
    } finally {
      setSavingCalamari(false);
    }
  }

  async function testCalamariIntegration() {
    if (testingCalamari) return;
    setTestingCalamari(true);
    setCalamariMessage("");
    try {
      const result = await api.testCalamariIntegration();
      setCalamariMessage(result?.holiday_scope_verified === false ? "Connection successful. Holiday scope could not be verified against a matching employee email." : "Connection successful.");
    } catch (err) {
      setCalamariMessage(err.message);
    } finally {
      setTestingCalamari(false);
    }
  }

  async function disconnectCalamariIntegration() {
    if (!window.confirm("Disconnect Calamari from ClockBook?")) return;
    setSavingCalamari(true);
    setCalamariMessage("");
    try {
      const result = await api.disconnectCalamariIntegration(calamariIntegration?.version ?? null);
      setCalamariIntegration(result);
      setCalamariApiKey("");
      setCalamariMessage("Calamari disconnected.");
      if (onIntegrationChanged) await onIntegrationChanged();
    } catch (err) {
      setCalamariMessage(err.message);
    } finally {
      setSavingCalamari(false);
    }
  }

  async function toggleInactivityAudit() {
    if (!canManageAuditRecording || savingInactivityAudit || inactivityAuditEnabled == null) return;
    setSavingInactivityAudit(true);
    setError("");
    try {
      const result = await api.setInactivityAuditStatus(!inactivityAuditEnabled);
      setInactivityAuditEnabled(!!result.enabled);
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingInactivityAudit(false);
    }
  }

  async function saveDelegationExclusions() {
    if (!realIsSuperAdmin || savingDelegationExclusions) return;
    setSavingDelegationExclusions(true);
    setDelegationMessage("");
    try {
      const result = await api.setDelegationSuggestionExclusions(delegationExclusions);
      setDelegationExclusions(Array.isArray(result?.exclusions) ? result.exclusions : []);
      setDelegationDefaults(Array.isArray(result?.defaults) ? result.defaults : delegationDefaults);
      setDelegationMessage("Delegation exclusions saved.");
    } catch (err) {
      setDelegationMessage(err.message || "Could not save delegation exclusions");
    } finally {
      setSavingDelegationExclusions(false);
    }
  }

  async function submitRole(e) {
    e.preventDefault();
    if (!newRole.trim()) return;
    try {
      await onAddRole(newRole);
      setNewRole("");
    } catch (err) {
      setError(err.message);
      setTimeout(() => setError(""), 4000);
    }
  }

  async function submitTaskType(e) {
    e.preventDefault();
    if (!newTaskType.trim()) return;
    try {
      await onAddTaskType(newTaskType, newTaskTypeBillable);
      setNewTaskType("");
      setNewTaskTypeBillable(false);
    } catch (err) {
      setError(err.message);
      setTimeout(() => setError(""), 4000);
    }
  }

  async function submitMetric(e) {
    e.preventDefault();
    if (!newMetric.trim()) return;
    try {
      await onAddTrackedMetric(newMetric);
      setNewMetric("");
    } catch (err) {
      setError(err.message);
      setTimeout(() => setError(""), 4000);
    }
  }

  async function submitLearningCategory(e) {
    e.preventDefault();
    if (!newLearningCategory.trim()) return;
    try {
      const created = await onAddLearningCategory(newLearningCategory);
      setManagedLearningCategories((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      setNewLearningCategory("");
    } catch (err) {
      setError(err.message);
      setTimeout(() => setError(""), 4000);
    }
  }

  async function saveLearningCategory(category) {
    const name = editingLearningCategoryName.trim();
    if (!name) return;
    try {
      const updated = await onUpdateLearningCategory(category.id, { name }, category.version || 1);
      setManagedLearningCategories((prev) => prev.map((c) => c.id === updated.id ? updated : c).sort((a, b) => a.name.localeCompare(b.name)));
      setEditingLearningCategoryId(null);
      setEditingLearningCategoryName("");
    } catch (err) {
      setError(err.message);
      setTimeout(() => setError(""), 4000);
    }
  }

  async function toggleLearningCategory(category) {
    try {
      const updated = await onUpdateLearningCategory(category.id, { is_active: !category.is_active }, category.version || 1);
      setManagedLearningCategories((prev) => prev.map((c) => c.id === updated.id ? updated : c));
      if (editingLearningCategoryId === category.id) {
        setEditingLearningCategoryId(null);
        setEditingLearningCategoryName("");
      }
    } catch (err) {
      setError(err.message);
      setTimeout(() => setError(""), 4000);
    }
  }

  async function submitPod(e) {
    e.preventDefault();
    if (!newPod.trim()) return;
    try {
      await onAddPod(newPod);
      setNewPod("");
    } catch (err) {
      setError(err.message);
      setTimeout(() => setError(""), 4000);
    }
  }

  async function runScan() {
    setScanning(true);
    setError("");
    try {
      const result = await api.scanCorruptedTasks();
      setScanResults(result.affected_tasks);
      setRepairResults({});
    } catch (err) {
      setError(err.message);
    } finally {
      setScanning(false);
    }
  }

  async function repairTask(taskId) {
    setRepairingId(taskId);
    try {
      const result = await api.repairTaskSegments(taskId);
      setRepairResults((prev) => ({ ...prev, [taskId]: result }));
      setScanResults((prev) => prev.filter((t) => t.id !== taskId));
    } catch (err) {
      setError(err.message);
    } finally {
      setRepairingId(null);
    }
  }

  return (
    <div className="cb-settings-page" style={{ position: "relative" }}>
      <div className="cb-page-head" style={{ marginBottom: 12 }}>
        <div>
          <div className="cb-page-title cb-serif">Settings</div>
          <div className="cb-page-sub">The fixed lists everyone picks from when setting up templates or logging a task.</div>
        </div>
      </div>
      <div style={{ visibility: platformSettingsReady ? "visible" : "hidden" }}>
      <WorkspaceSettingsCard
        workspaces={workspaces}
        activeWorkspaceId={activeWorkspaceId}
        onSwitchWorkspace={onSwitchWorkspace}
        onWorkspaceCreated={onWorkspaceCreated}
        canManageBranding={canManageBranding}
        onBrandingUpdated={onBrandingUpdated}
        onPlatformResolved={() => setPlatformSettingsReady(true)}
        realIsSuperAdmin={realIsSuperAdmin}
        viewMode={viewMode}
      />
      {realIsSuperAdmin && showDemoModeControls && (
        <div className="cb-tmpl-card" style={SETTINGS_CARD_STYLE}>
          <div className="cb-tmpl-head" style={SETTINGS_HEAD_STYLE}>
            <div>
              <div className="cb-tmpl-field">Demo</div>
              <div className="cb-tmpl-name">View mode</div>
            </div>
          </div>
          <div style={SETTINGS_BODY_STYLE}>
            <div className="cb-hint" style={{ marginBottom: 8 }}>
              Preview Clockbook as a normal staff member or admin without changing your real Super Admin role. Settings stays available so you can always switch back.
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {[
                ["member", "Staff View"],
                ["admin", "Admin View"],
                ["super_admin", "Super Admin View"],
              ].map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className={`cb-btn cb-btn-sm ${viewMode === mode ? "cb-btn-primary" : ""}`}
                  onClick={() => onViewModeChange && onViewModeChange(mode)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {realIsSuperAdmin && viewMode === "super_admin" && (() => {
        // Keep the real staff/admin permissions list exactly as before. The Super Admin's
        // training/demo profile is separate so it cannot shadow or alter a real member row.
        const DEMO_ADMIN_PERMISSION_ID = "__clockbook_demo_admin_profile__";
        const demoMember = currentUser ? {
          ...currentUser,
          id: DEMO_ADMIN_PERMISSION_ID,
          role: "admin",
          additional_permissions: demoAdminPermissions,
          can_view_leave_capacity_insights: demoAdminPermissions.includes(ACCESS_PERMISSION.INSIGHTS_LEAVE_CAPACITY),
          __demo_admin_profile: true,
        } : null;
        const eligibleMembers = members.filter((m) => m.role !== "super_admin").sort((a, b) => a.name.localeCompare(b.name));
        const normalizedSearch = permissionSearch.trim().toLowerCase();
        const visibleMembers = normalizedSearch
          ? eligibleMembers.filter((m) => `${m.name} ${roleLabel(m.role)}`.toLowerCase().includes(normalizedSearch))
          : eligibleMembers;
        const selected = permissionMemberId === DEMO_ADMIN_PERMISSION_ID
          ? demoMember
          : (eligibleMembers.find((m) => m.id === permissionMemberId) || null);
        const isDemoAdminProfile = !!selected?.__demo_admin_profile;
        const selectedPermissions = new Set(selected?.additional_permissions || []);
        if (selected?.can_view_leave_capacity_insights) selectedPermissions.add(ACCESS_PERMISSION.INSIGHTS_LEAVE_CAPACITY);
        const togglePermission = async (permission, enabled) => {
          if (!selected) return;
          const next = new Set(selectedPermissions);
          if (enabled) next.add(permission); else next.delete(permission);
          if (isDemoAdminProfile) {
            if (onChangeDemoAdminPermissions) onChangeDemoAdminPermissions(Array.from(next));
            return;
          }
          if (!onChangeAdditionalPermissions) return;
          await onChangeAdditionalPermissions(selected.id, Array.from(next));
        };
        const checkbox = (permission, label, description, adminOnly = false) => {
          const disabled = adminOnly && selected?.role !== "admin";
          return <label key={permission} style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "11px 0", borderTop: "1px solid var(--border)", opacity: disabled ? 0.5 : 1, cursor: disabled ? "default" : "pointer" }}>
            <input type="checkbox" checked={selectedPermissions.has(permission)} disabled={!selected || disabled} onChange={(e) => togglePermission(permission, e.target.checked)} style={{ marginTop: 3 }} />
            <span><span style={{ display: "block", fontSize: 13.5, fontWeight: 700 }}>{label}</span><span className="cb-hint">{description}</span></span>
          </label>;
        };
        const permissionCount = (member) => {
          const values = new Set(member?.additional_permissions || []);
          if (member?.can_view_leave_capacity_insights) values.add(ACCESS_PERMISSION.INSIGHTS_LEAVE_CAPACITY);
          return values.size;
        };
        return <>
          <div className="cb-tmpl-card" style={SETTINGS_CARD_STYLE}>
            <div className="cb-tmpl-head" style={SETTINGS_HEAD_STYLE}>
              <div><div className="cb-tmpl-field">Permissions</div><div className="cb-tmpl-name">Additional access</div></div>
            </div>
            <div style={SETTINGS_BODY_STYLE}>
              <div className="cb-hint" style={{ marginBottom: 10 }}>
                Grant selected access without changing someone's role. Only Super Admins can change these permissions. Your own Admin demo profile is available here for training previews and does not change your real Super Admin account. Admin report access always stays within that Admin's normal pod/team scope.
              </div>
              {demoMember && (
                <div style={{ border: "1px solid var(--border)", borderRadius: 9, overflow: "hidden", maxWidth: 760, marginBottom: 10 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, flexWrap: "wrap", padding: "10px 12px", background: "var(--surface)" }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{demoMember.name}</div>
                      <div className="cb-hint">Admin demo · {permissionCount(demoMember) ? `${permissionCount(demoMember)} additional permission${permissionCount(demoMember) === 1 ? "" : "s"}` : "No additional access"}</div>
                    </div>
                    <button type="button" className="cb-btn cb-btn-sm" onClick={() => setPermissionMemberId(DEMO_ADMIN_PERMISSION_ID)}>Edit demo permissions</button>
                  </div>
                </div>
              )}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", maxWidth: 760 }}>
                <div className="cb-hint">{`${eligibleMembers.length} staff/admin account${eligibleMembers.length === 1 ? "" : "s"}`}</div>
                <button type="button" className="cb-btn cb-btn-sm" onClick={() => setPermissionListOpen((open) => !open)}>
                  {permissionListOpen ? "Hide staff" : "Show staff"}
                </button>
              </div>
              {permissionListOpen && <>
                <div style={{ maxWidth: 420, margin: "10px 0" }}>
                  <input spellCheck={false} lang="en" className="cb-input" value={permissionSearch} onChange={(e) => setPermissionSearch(e.target.value)} placeholder="Search staff or admin..." />
                </div>
                <div style={{ border: "1px solid var(--border)", borderRadius: 9, overflow: "hidden", maxWidth: 760, maxHeight: 360, overflowY: "auto" }}>
                  {visibleMembers.length === 0 ? <div className="cb-empty" style={{ padding: 18 }}>No matching staff or admins.</div> : visibleMembers.map((member, index) => {
                    const count = permissionCount(member);
                    return <div key={member.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, flexWrap: "wrap", padding: "10px 12px", borderTop: index ? "1px solid var(--border)" : "none", background: "var(--surface)" }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{member.name}</div>
                        <div className="cb-hint">{member.__demo_admin_profile ? "Admin demo" : roleLabel(member.role)} · {count ? `${count} additional permission${count === 1 ? "" : "s"}` : "No additional access"}</div>
                      </div>
                      <button type="button" className="cb-btn cb-btn-sm" onClick={() => setPermissionMemberId(member.id)}>Edit permissions</button>
                    </div>;
                  })}
                </div>
              </>}
            </div>
          </div>

          {selected && (
            <div className="cb-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) setPermissionMemberId(""); }}>
              <div className="cb-modal" style={{ maxWidth: 620 }}>
                <div className="cb-modal-head">
                  <div>
                    <div className="cb-modal-title">Edit permissions</div>
                    <div className="cb-hint" style={{ marginTop: 2 }}>{selected.name} · {isDemoAdminProfile ? "Admin demo" : roleLabel(selected.role)}</div>
                  </div>
                  <button type="button" className="cb-icon-btn" onClick={() => setPermissionMemberId("")}><X size={16} /></button>
                </div>
                <div className="cb-modal-body">
                  <div className="cb-hint" style={{ marginBottom: 12 }}>
                    {isDemoAdminProfile
                      ? "Demo only: use these switches to preview the same delegated access a normal Admin can receive. Your real Super Admin permissions are unchanged."
                      : "These permissions add specific access without changing the person's main role. Report access for Admins remains restricted to their normal pod/team scope."}
                  </div>
                  <div style={{ fontSize: 13.5, fontWeight: 750, margin: "4px 0 6px" }}>Insights</div>
                  {checkbox(ACCESS_PERMISSION.INSIGHTS_LEAVE_CAPACITY, integrationStatus.calamari_connected ? "Leave & capacity insights" : "Capacity insights", integrationStatus.calamari_connected ? "View Leave Trends and Capacity & Utilisation in Insights." : "View Capacity & Utilisation in Insights. Leave Trends will appear when Calamari is connected.")}
                  <div style={{ fontSize: 13.5, fontWeight: 750, margin: "18px 0 6px" }}>Team & Staff</div>
                  {selected.role !== "admin" && <div className="cb-hint" style={{ marginBottom: 6 }}>Elevated administration permissions can only be granted to Admins.</div>}
                  {checkbox(ACCESS_PERMISSION.MANAGE_PODS, "Manage pods", "Create/delete pods and reassign people only within existing Admin pod scope.", true)}
                  {checkbox(ACCESS_PERMISSION.MANAGE_WORK_SCHEDULES, "Manage work schedules & holidays", "Manage shared schedules and holiday calendars when workspace-wide. Pod-restricted Admins can assign existing schedules within their pod.", true)}
                  {checkbox(ACCESS_PERMISSION.MANAGE_UTILISATION, "Manage Utilisation Targets", "Manage targets and dashboard visibility. Pod-restricted admins can manage ordinary staff in their pod only. Unrestricted admins can also manage admins, including themselves; Super Admin targets additionally require Manage Super Admins.", true)}
                  {checkbox(ACCESS_PERMISSION.ASSIGN_PODS_ACROSS_PODS, "Assign pods across workspace", "Change other non-Super-Admin employees’ pods across the workspace. Does not allow changing your own pod or grant access to other staff settings or reports.", true)}
                  {checkbox(ACCESS_PERMISSION.CHANGE_OWN_POD, "Change own pod", "Change only your own pod assignment. Does not grant permission to reassign anyone else.", true)}
                  {checkbox(ACCESS_PERMISSION.ADD_STAFF_MANUALLY, "Add staff manually", "Create a new staff login directly from the Staff page.", true)}
                  {checkbox(ACCESS_PERMISSION.MANAGE_LEARNING_CATEGORIES, "Manage L&D categories", "Create, rename, archive and restore Learning & Development categories.", true)}
                  {checkbox(ACCESS_PERMISSION.MANAGE_DELEGATION_EXCLUSIONS, "Manage delegation exclusions", "Choose work types that Insights must never suggest for delegation.", true)}
                  {checkbox(ACCESS_PERMISSION.MANAGE_SUPER_ADMINS, "Manage Super Admins", "Make Super Admin accounts visible like staff within this Admin's existing Dashboard, Insights, Karbon Check, L&D and granted Reports access. This does not allow role, security, permission or credential changes to Super Admins.", true)}
                  {checkbox(ACCESS_PERMISSION.VIEW_TRACKED_TIME, "View tracked time", "See the original automatically tracked time alongside final Duration in Export. Without this permission, Admins see Duration only.", true)}
                  <div style={{ fontSize: 13.5, fontWeight: 750, margin: "18px 0 6px" }}>Workspace</div>
                  {checkbox(ACCESS_PERMISSION.MANAGE_WORKSPACE_BRANDING, "Manage workspace branding", "Change the workspace logo and branding settings.", true)}
                  {checkbox(ACCESS_PERMISSION.MANAGE_INTEGRATIONS, "Manage integrations", "Connect, replace, test or disconnect Karbon and Calamari credentials.", true)}
                  {checkbox(ACCESS_PERMISSION.MANAGE_MCP_ACCESS, "Manage MCP access", "Invite staff to verify their identities, authorise or revoke MCP access and manage task proposal access within your permitted staff scope.", true)}
                  {checkbox(ACCESS_PERMISSION.MANAGE_RECOVERY_NOTIFICATIONS, "Manage recovery notifications", "Configure the interval for unanswered browser recovery reminders across the workspace. Does not change recovery, timer or audit rules.", true)}
                  {checkbox(ACCESS_PERMISSION.MANAGE_KARBON_PLANNER, "Manage Karbon Work in Planner", "Manage Karbon Planner access and write settings. Pod-restricted Admins can manage authorised employees in their own pod only. Does not grant credential, mapping or native Automations control.", true)}
                  {checkbox(ACCESS_PERMISSION.PERSPECTIVES, "Manage Daily Perspectives", "Manage the workspace perspective library.", true)}
                  {checkbox(ACCESS_PERMISSION.BIRTHDAY_WISHES, "Manage Birthday Wishes", "Manage the workspace birthday wish library.", true)}
                  {checkbox(ACCESS_PERMISSION.SEASONAL, "Manage Seasonal Celebrations", "Manage workspace holiday settings and snowfall.", true)}
                  {checkbox(ACCESS_PERMISSION.MANAGE_AUDIT_RECORDING, "Manage audit recording", "Turn inactivity/audit event recording on or off for the workspace.", true)}
                  <div style={{ fontSize: 13.5, fontWeight: 750, margin: "18px 0 6px" }}>Reports</div>
                  {selected.role !== "admin" && <div className="cb-hint" style={{ marginBottom: 6 }}>Report access can only be granted to Admins.</div>}
                  {checkbox(ACCESS_PERMISSION.REPORT_CLIENT_WORKLOAD, "View Client Workload Report", "Read-only bank, Dext and review-time comparisons scoped to clients assigned to the Admin's pod.", true)}
                  {checkbox(ACCESS_PERMISSION.REPORT_HELP, "Help activity", "View the Help activity report for the Admin's permitted team scope.", true)}
                  {checkbox(ACCESS_PERMISSION.REPORT_OVERRIDES, "Manual overrides", "View the Manual overrides report for records already visible to that Admin.", true)}
                  {checkbox(ACCESS_PERMISSION.REPORT_AUDIT, "Audit", "View inactivity and login-to-shutdown audit reporting for the Admin's permitted team scope.", true)}
                  {checkbox(ACCESS_PERMISSION.TIME_INTEGRITY_AUDIT, "View Time Integrity Audit", "View the Time Integrity Audit for the Admin's permitted team scope. The calculation and flags remain management-only and are enforced by the backend.", true)}
                  {checkbox(ACCESS_PERMISSION.ACTIVITY_TRENDS, "View Activity & Time Trends", "Read-only historical activity and recorded-time report within the Admin’s permitted pod and tenant.", true)}
                  {checkbox(ACCESS_PERMISSION.CONNECTION_DIAGNOSTICS, "View Connection Diagnostics", "Read-only login, logout, connection and browser permission diagnostic history for the Admin's permitted team scope.", true)}
                  <div style={{ fontSize: 13.5, fontWeight: 750, margin: "18px 0 6px" }}>Always Super Admin only</div>
                  <div className="cb-hint" style={{ borderTop: "1px solid var(--border)", paddingTop: 10 }}>Additional Admin Permissions, Super Admin promotion/demotion, emergency workspace session revocation, Platform Admin controls, cross-pod Super Admin reporting, and Demo/View Mode cannot be delegated.</div>
                </div>
                <div className="cb-modal-foot">
                  <button type="button" className="cb-btn" onClick={() => setPermissionMemberId("")}>Done</button>
                </div>
              </div>
            </div>
          )}
        </>;
      })()}

      {canManageDelegationExclusions && (
        <div className="cb-tmpl-card" style={SETTINGS_CARD_STYLE}>
          <div className="cb-tmpl-head" style={SETTINGS_HEAD_STYLE}>
            <div>
              <div className="cb-tmpl-field">Insights</div>
              <div className="cb-tmpl-name">Delegation suggestion exclusions</div>
            </div>
          </div>
          <div style={SETTINGS_BODY_STYLE}>
            <div className="cb-hint" style={{ marginBottom: 10, maxWidth: 760 }}>
              Choose work that Insights must never suggest for delegation. This only filters the delegation suggestions; it does not change tracked time, billable status, capacity, or reporting.
            </div>
            {!delegationExclusionsLoaded ? (
              <SettingsLoadingBlock rows={3} minHeight={90} />
            ) : (() => {
              const fixedOptions = ["Admin", "Support given", "Support received", BUILTIN_LEARNING_TASK_TYPE];
              const options = [...fixedOptions, ...taskTypes.map((t) => (t.name || "").trim()).filter(Boolean)]
                .filter((label, index, rows) => rows.findIndex((item) => item.toLowerCase() === label.toLowerCase()) === index);
              const selectedKeys = new Set(delegationExclusions.map((value) => String(value || "").toLowerCase()));
              const toggle = (label) => {
                const key = label.toLowerCase();
                setDelegationMessage("");
                setDelegationExclusions((prev) => {
                  const exists = prev.some((value) => String(value || "").toLowerCase() === key);
                  return exists ? prev.filter((value) => String(value || "").toLowerCase() !== key) : [...prev, label];
                });
              };
              return (
                <>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,220px),1fr))", gap: 8, maxWidth: 900 }}>
                    {options.map((label) => (
                      <label key={label.toLowerCase()} style={{ display: "flex", alignItems: "center", gap: 9, border: "1px solid var(--border)", borderRadius: 8, padding: "9px 10px", background: "var(--surface)", cursor: "pointer", minWidth: 0 }}>
                        <input
                          type="checkbox"
                          checked={selectedKeys.has(label.toLowerCase())}
                          onChange={() => toggle(label)}
                          style={{ width: 16, height: 16, flexShrink: 0 }}
                        />
                        <span style={{ fontSize: 13.5, minWidth: 0 }}>{label}</span>
                      </label>
                    ))}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginTop: 12 }}>
                    <button type="button" className="cb-btn cb-btn-sm cb-btn-primary" onClick={saveDelegationExclusions} disabled={savingDelegationExclusions}>
                      {savingDelegationExclusions ? "Saving..." : "Save exclusions"}
                    </button>
                    <button type="button" className="cb-btn cb-btn-sm" onClick={() => { setDelegationExclusions(delegationDefaults); setDelegationMessage(""); }} disabled={savingDelegationExclusions}>
                      Restore defaults
                    </button>
                    {delegationMessage && <span className="cb-hint">{delegationMessage}</span>}
                  </div>
                  <div className="cb-hint" style={{ marginTop: 8 }}>Meetings remain excluded automatically because they are not treated as repeatable delegation work.</div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {effectiveIsAdmin && (
      <div className="cb-tmpl-card" style={SETTINGS_CARD_STYLE}>
        <div className="cb-tmpl-head" style={SETTINGS_HEAD_STYLE}>
          <div>
            <div className="cb-tmpl-field">Setup</div>
            <div className="cb-tmpl-name">Roles, task types, and tracked numbers</div>
          </div>
        </div>
        <div className="cb-settings-setup" style={SETTINGS_BODY_STYLE}>
          <div className="cb-settings-setup-column">
            <div className="cb-label" style={{ marginBottom: 8 }}>Roles</div>
            {roles.map((r) => (
              <div key={r.id} className="cb-client-account-row">
                <div style={{ fontSize: 13.5 }}>{r.name}</div>
                <button className="cb-icon-btn cb-btn-danger" onClick={() => onDeleteRole(r.id)}><Trash2 size={13} /></button>
              </div>
            ))}
            {roles.length === 0 && <div className="cb-hint" style={{ marginBottom: 8 }}>No roles added yet.</div>}
            <form onSubmit={submitRole} className="cb-settings-inline-form" style={{ marginTop: 8 }}>
              <input spellCheck={false} lang="en" className="cb-input" placeholder="e.g. Manager" value={newRole} onChange={(e) => setNewRole(e.target.value)} />
              <button type="submit" className="cb-btn cb-btn-sm" style={{ flexShrink: 0 }}><Plus size={13} />Add</button>
            </form>
          </div>
          <div className="cb-settings-setup-column cb-settings-task-types">
            <div className="cb-label" style={{ marginBottom: 8 }}>Task types</div>
            {taskTypes.map((t) => {
              const isBuiltIn = [BUILTIN_HELPING_TASK_TYPE, BUILTIN_LEARNING_TASK_TYPE].includes((t.name || "").trim());
              return (
                <div key={t.id} className="cb-client-account-row" style={{ gap: 10 }}>
                  <div style={{ fontSize: 13.5, flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
                    <span>{t.name}</span>
                    {isBuiltIn && (
                      <span style={{ fontSize: 10.5, fontWeight: 700, color: "var(--ink-soft)", background: "#F1F3F5", border: "1px solid var(--border)", borderRadius: 999, padding: "2px 6px" }}>Built-in</span>
                    )}
                  </div>
                  <button
                    type="button"
                    className="cb-btn cb-btn-sm"
                    disabled={isBuiltIn}
                    onClick={() => !isBuiltIn && onUpdateTaskTypeBilling(t.id, !t.is_billable)}
                    style={{ minWidth: 92, justifyContent: "center", color: t.is_billable ? "#168A45" : "var(--ink-soft)", background: t.is_billable ? "#EAF8EF" : "#F5F6F7", opacity: isBuiltIn ? 0.72 : 1, cursor: isBuiltIn ? "default" : undefined }}
                    title={isBuiltIn ? `${t.name} is built in and fixed as non-billable` : "Used by Capacity & Utilization"}
                  >
                    {t.is_billable ? "Billable" : "Non-billable"}
                  </button>
                  {!isBuiltIn && t.is_billable && <TaskTypePeriodSettings taskType={t} onSave={onUpdateTaskTypePeriod} />}
                  {!isBuiltIn && (
                    <button className="cb-icon-btn cb-btn-danger" onClick={() => onDeleteTaskType(t.id)}><Trash2 size={13} /></button>
                  )}
                </div>
              );
            })}
            {taskTypes.length === 0 && <div className="cb-hint" style={{ marginBottom: 8 }}>No task types added yet.</div>}
            <form onSubmit={submitTaskType} className="cb-settings-inline-form" style={{ marginTop: 8 }}>
              <input spellCheck={false} lang="en" className="cb-input" placeholder="e.g. Advisory" value={newTaskType} onChange={(e) => setNewTaskType(e.target.value)} />
              <button
                type="button"
                className="cb-btn cb-btn-sm"
                onClick={() => setNewTaskTypeBillable((v) => !v)}
                style={{ minWidth: 92, justifyContent: "center", color: newTaskTypeBillable ? "#168A45" : "var(--ink-soft)", background: newTaskTypeBillable ? "#EAF8EF" : "#F5F6F7" }}
              >
                {newTaskTypeBillable ? "Billable" : "Non-billable"}
              </button>
              <button type="submit" className="cb-btn cb-btn-sm" style={{ flexShrink: 0 }}><Plus size={13} />Add</button>
            </form>
            <div className="cb-hint" style={{ marginTop: 6 }}>Billable status is used by Capacity &amp; Utilization; task type names no longer need a “Billable:” prefix.</div>
          </div>
          <div className="cb-settings-setup-column">
            <div className="cb-label" style={{ marginBottom: 8 }}>Tracked numbers</div>
            {trackedMetrics.map((m) => (
              <div key={m.id} className="cb-client-account-row">
                <div style={{ fontSize: 13.5 }}>{m.name}</div>
                <button className="cb-icon-btn cb-btn-danger" onClick={() => onDeleteTrackedMetric(m.id)}><Trash2 size={13} /></button>
              </div>
            ))}
            {trackedMetrics.length === 0 && <div className="cb-hint" style={{ marginBottom: 8 }}>Nothing added yet.</div>}
            <form onSubmit={submitMetric} className="cb-settings-inline-form" style={{ marginTop: 8 }}>
              <input spellCheck={false} lang="en" className="cb-input" placeholder="e.g. Unreconciled transactions" value={newMetric} onChange={(e) => setNewMetric(e.target.value)} />
              <button type="submit" className="cb-btn cb-btn-sm" style={{ flexShrink: 0 }}><Plus size={13} />Add</button>
            </form>
          </div>
          {error && <div className="cb-error" style={{ width: "100%" }}>{error}</div>}
        </div>
      </div>
      )}

      {canManageLearningCategories && (
        <div className="cb-tmpl-card" style={SETTINGS_CARD_STYLE}>
          <div className="cb-tmpl-head" style={SETTINGS_HEAD_STYLE}>
            <div>
              <div className="cb-tmpl-field">Learning & Development</div>
              <div className="cb-tmpl-name">Learning Categories</div>
            </div>
          </div>
          <div style={SETTINGS_BODY_STYLE}>
            <div className="cb-hint" style={{ marginBottom: 8 }}>Manage the categories staff can choose when completing L&D. Renaming or archiving a category affects future entries only; historical learning records keep the category originally submitted.</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,300px),1fr))", gap: "0 16px" }}>
              {managedLearningCategories.map((c) => <div key={c.id} className="cb-client-account-row" style={{ opacity: c.is_active ? 1 : 0.65, gap: 8 }}>
                {editingLearningCategoryId === c.id ? <>
                  <input spellCheck={false} lang="en" className="cb-input" value={editingLearningCategoryName} onChange={(e) => setEditingLearningCategoryName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); saveLearningCategory(c); } if (e.key === "Escape") { setEditingLearningCategoryId(null); setEditingLearningCategoryName(""); } }} autoFocus />
                  <button type="button" className="cb-btn cb-btn-sm cb-btn-primary" onClick={() => saveLearningCategory(c)}>Save</button>
                  <button type="button" className="cb-btn cb-btn-sm" onClick={() => { setEditingLearningCategoryId(null); setEditingLearningCategoryName(""); }}>Cancel</button>
                </> : <>
                  <div style={{ fontSize: 13.5, flex: 1, minWidth: 0 }}><span>{c.name}</span>{!c.is_active && <span className="cb-hint" style={{ marginLeft: 7 }}>(Archived)</span>}</div>
                  <button type="button" className="cb-icon-btn" title="Rename category" onClick={() => { setEditingLearningCategoryId(c.id); setEditingLearningCategoryName(c.name); }}><Edit3 size={13} /></button>
                  <button type="button" className="cb-icon-btn" title={c.is_active ? "Archive category" : "Restore category"} onClick={() => toggleLearningCategory(c)}>{c.is_active ? <Ban size={13} /> : <RotateCcw size={13} />}</button>
                </>}
              </div>)}
            </div>
            {managedLearningCategories.length === 0 && <div className="cb-hint" style={{ marginBottom: 8 }}>No learning categories configured yet.</div>}
            <form onSubmit={submitLearningCategory} className="cb-settings-inline-form" style={{ marginTop: 8, maxWidth: 430 }}>
              <input spellCheck={false} lang="en" className="cb-input" placeholder="e.g. Advisory" value={newLearningCategory} onChange={(e) => setNewLearningCategory(e.target.value)} />
              <button type="submit" className="cb-btn cb-btn-sm"><Plus size={13} />Add category</button>
            </form>
          </div>
        </div>
      )}

      {effectiveIsAdmin && (
        <div className="cb-tmpl-card" style={SETTINGS_CARD_STYLE}>
          <div className="cb-tmpl-head" style={SETTINGS_HEAD_STYLE}>
            <div>
              <div className="cb-tmpl-field">Teams</div>
              <div className="cb-tmpl-name">Pods</div>
            </div>
          </div>
          <div style={SETTINGS_BODY_STYLE}>
            <div className="cb-hint" style={{ marginBottom: 8 }}>
              Assign an Admin to a pod on the Staff page to limit their time and task data to that pod. An Admin without a pod can view all members within their permitted scope.
              {!canManagePods && " Pod creation, deletion, and assignment require additional Admin access."}
            </div>
            {pods.map((p) => (
              <div key={p.id} className="cb-client-account-row">
                <div style={{ fontSize: 13.5 }}>{p.name}</div>
                {canManagePods && (
                  <button className="cb-icon-btn cb-btn-danger" onClick={() => onDeletePod(p.id)}><Trash2 size={13} /></button>
                )}
              </div>
            ))}
            {pods.length === 0 && <div className="cb-hint" style={{ marginBottom: 8 }}>No pods created yet.</div>}
            {canManagePods && (
              <form onSubmit={submitPod} className="cb-settings-inline-form" style={{ marginTop: 6, maxWidth: 360 }}>
                <input spellCheck={false} lang="en" className="cb-input" placeholder="e.g. Bookkeeping Pod 1" value={newPod} onChange={(e) => setNewPod(e.target.value)} />
                <button type="submit" className="cb-btn cb-btn-sm" style={{ flexShrink: 0 }}><Plus size={13} />Add</button>
              </form>
            )}
          </div>
        </div>
      )}

      {canManageIntegrations && (
        <div className="cb-tmpl-card cb-integrations-card" style={SETTINGS_CARD_STYLE}>
          <div className="cb-tmpl-head" style={SETTINGS_HEAD_STYLE}>
            <div>
              <div className="cb-tmpl-field">Settings</div>
              <div className="cb-tmpl-name">Integrations</div>
            </div>
          </div>
          <div style={SETTINGS_BODY_STYLE}>
            <div className="cb-hint" style={{ marginBottom: 12 }}>
              Manage external services connected to this ClockBook workspace. Saved credentials are encrypted on the server and are never returned to the browser after saving.
            </div>

            <div style={{ padding: "2px 0 4px" }}>
              <div className="cb-tmpl-name" style={{ marginBottom: 6 }}>Karbon</div>
              <div className="cb-hint" style={{ marginBottom: 8 }}>
                Connect this ClockBook workspace to its Karbon account.
              </div>
              {karbonIntegration == null ? (
                <SettingsLoadingBlock rows={3} minHeight={72} />
              ) : karbonIntegration?.connected ? (
                <>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
                    <span style={{ fontSize: 13.5, fontWeight: 650, color: "var(--green)" }}>Connected</span>
                    <span className="cb-hint">Application ID ••••{karbonIntegration.application_id_hint || ""}</span>
                    <span className="cb-hint">Access Key ••••{karbonIntegration.access_key_hint || ""}</span>
                    {karbonIntegration.source === "environment" && <span className="cb-hint">Legacy environment configuration</span>}
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
                    <button type="button" className="cb-btn cb-btn-sm" onClick={testKarbonIntegration} disabled={testingKarbon || savingKarbon}>
                      {testingKarbon ? "Testing..." : "Test connection"}
                    </button>
                    <button type="button" className="cb-btn cb-btn-sm cb-btn-danger" onClick={disconnectKarbonIntegration} disabled={savingKarbon}>Disconnect</button>
                  </div>
                  <div className="cb-hint" style={{ marginBottom: 8 }}>Replace credentials</div>
                </>
              ) : (
                <div className="cb-hint" style={{ marginBottom: 8 }}>Not connected</div>
              )}
              <form onSubmit={saveKarbonIntegration} className="cb-settings-form-row" style={{ maxWidth: 900 }}>
                <div>
                  <label className="cb-label" style={{ display: "block", marginBottom: 6 }}>Application ID</label>
                  <input type="password" autoComplete="new-password" className="cb-input" placeholder="Paste Karbon Application ID" value={karbonApplicationId} onChange={(e) => setKarbonApplicationId(e.target.value)} />
                </div>
                <div>
                  <label className="cb-label" style={{ display: "block", marginBottom: 6 }}>Access Key</label>
                  <input type="password" autoComplete="new-password" className="cb-input" placeholder="Paste Karbon Access Key" value={karbonAccessKey} onChange={(e) => setKarbonAccessKey(e.target.value)} />
                </div>
                <div className="cb-settings-form-action">
                  <button type="submit" className="cb-btn cb-btn-primary" style={{ minHeight: 40, whiteSpace: "nowrap" }} disabled={savingKarbon || !karbonApplicationId.trim() || !karbonAccessKey.trim()}>
                    {savingKarbon ? "Connecting..." : karbonIntegration?.connected ? "Replace" : "Connect Karbon"}
                  </button>
                </div>
              </form>
              <div className="cb-hint" style={{ marginTop: 6 }}>The saved values are not displayed again. Karbon Check uses this workspace connection for authorised staff.</div>
              {karbonMessage && <div className={karbonMessage.toLowerCase().includes("successful") || karbonMessage.toLowerCase().includes("connected") ? "cb-hint" : "cb-error"} style={{ marginTop: 10 }}>{karbonMessage}</div>}
              <KarbonWorkTypeRules pageScope={navigationScope(currentUser, activeWorkspaceId)} key={`work-types:${activeWorkspaceId}:${karbonIntegration?.version ?? "loading"}:${karbonIntegration?.connected ?? false}`} templates={templates} />
              {canManageKarbonPlanner && <KarbonPlannerSettings key={`planner-settings:${activeWorkspaceId}:${viewMode}:${karbonIntegration?.version ?? "loading"}:${karbonIntegration?.connected ?? false}`} demoAdmin={demoKarbonPlannerAdmin} onSaved={onIntegrationChanged} />}
            </div>

            <div style={{ borderTop: "1px solid var(--line)", margin: "18px 0 16px" }} />

            <div style={{ padding: "2px 0 4px" }}>
              <div className="cb-tmpl-name" style={{ marginBottom: 6 }}>Calamari</div>
              <div className="cb-hint" style={{ marginBottom: 8 }}>
                Uses approved time off and employee public holidays to reduce available capacity. Remote-work requests do not reduce capacity. Staff are matched by their ClockBook email address.
              </div>
              {calamariIntegration == null ? (
                <SettingsLoadingBlock rows={3} minHeight={72} />
              ) : calamariIntegration?.connected ? (
                <>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
                    <span style={{ fontSize: 13.5, fontWeight: 650, color: "var(--green)" }}>Connected</span>
                    <span className="cb-hint">{calamariIntegration.tenant}.calamari.io</span>
                    <span className="cb-hint">API key ••••{calamariIntegration.api_key_hint || ""}</span>
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
                    <button type="button" className="cb-btn cb-btn-sm" onClick={testCalamariIntegration} disabled={testingCalamari || savingCalamari}>
                      {testingCalamari ? "Testing..." : "Test connection"}
                    </button>
                    <button type="button" className="cb-btn cb-btn-sm cb-btn-danger" onClick={disconnectCalamariIntegration} disabled={savingCalamari}>Disconnect</button>
                  </div>
                  <div className="cb-hint" style={{ marginBottom: 8 }}>Replace connection</div>
                </>
              ) : (
                <div className="cb-hint" style={{ marginBottom: 8 }}>Not connected</div>
              )}
              <form onSubmit={saveCalamariIntegration} className="cb-settings-form-row cb-settings-calamari-form" style={{ maxWidth: 900 }}>
                <div>
                  <label className="cb-label" style={{ display: "block", marginBottom: 6 }}>Workspace</label>
                  <input spellCheck={false} lang="en" className="cb-input" placeholder="e.g. your-workspace" value={calamariTenant} onChange={(e) => setCalamariTenant(e.target.value)} />
                </div>
                <div>
                  <label className="cb-label" style={{ display: "block", marginBottom: 6 }}>API key</label>
                  <input type="password" autoComplete="new-password" className="cb-input" placeholder="Paste Calamari API key" value={calamariApiKey} onChange={(e) => setCalamariApiKey(e.target.value)} />
                </div>
                <button type="submit" className="cb-btn cb-btn-primary" style={{ minHeight: 40, whiteSpace: "nowrap" }} disabled={savingCalamari || !calamariTenant.trim() || !calamariApiKey.trim()}>
                  {savingCalamari ? "Connecting..." : calamariIntegration?.connected ? "Replace" : "Connect Calamari"}
                </button>
              </form>
              <div className="cb-hint" style={{ marginTop: 6 }}>Enter the workspace portion of your Calamari URL (for example, "your-workspace" from your-workspace.calamari.io). Create the Calamari key with Absence Requests and Holidays access. The saved key is encrypted and is not displayed again.</div>
              {calamariMessage && <div className={calamariMessage.toLowerCase().includes("successful") || calamariMessage.toLowerCase().includes("connected") ? "cb-hint" : "cb-error"} style={{ marginTop: 10 }}>{calamariMessage}</div>}
            </div>
          </div>
        </div>
      )}

      {canManageMcpAccess && activeWorkspaceId && (
        <div className="cb-tmpl-card" style={SETTINGS_CARD_STYLE}>
          <div className="cb-tmpl-head" style={SETTINGS_HEAD_STYLE}><div><div className="cb-tmpl-field">Workspace</div><div className="cb-tmpl-name">MCP integration</div></div></div>
          <div style={SETTINGS_BODY_STYLE}><McpSettings key={`mcp-settings:${activeWorkspaceId}:${demoMcpAdmin}`} workspaceId={activeWorkspaceId} demoAdmin={demoMcpAdmin}/></div>
        </div>
      )}

      {canManageKarbonPlanner && !canManageIntegrations && (
        <div className="cb-tmpl-card" style={SETTINGS_CARD_STYLE}>
          <div className="cb-tmpl-head" style={SETTINGS_HEAD_STYLE}><div><div className="cb-tmpl-field">Workspace</div><div className="cb-tmpl-name">Karbon Planner access</div></div></div>
          <div style={SETTINGS_BODY_STYLE}><KarbonPlannerSettings key={`planner-settings:${activeWorkspaceId}:${viewMode}`} demoAdmin={demoKarbonPlannerAdmin} onSaved={onIntegrationChanged} /></div>
        </div>
      )}

      {canManageRecoveryNotifications && activeWorkspaceId && (
        <div className="cb-tmpl-card" style={SETTINGS_CARD_STYLE}>
          <div className="cb-tmpl-head" style={SETTINGS_HEAD_STYLE}><div><div className="cb-tmpl-field">Workspace</div><div className="cb-tmpl-name">Recovery notifications</div></div></div>
          <div style={SETTINGS_BODY_STYLE}><RecoveryNotificationSettings key={`recovery-notifications:${activeWorkspaceId}:${viewMode}`}/></div>
        </div>
      )}

      {canManageAuditRecording && (
        <div className="cb-tmpl-card" style={SETTINGS_CARD_STYLE}>
          <div className="cb-tmpl-head" style={SETTINGS_HEAD_STYLE}>
            <div>
              <div className="cb-tmpl-field">Audit</div>
              <div className="cb-tmpl-name">Audit recording</div>
            </div>
          </div>
          <div style={SETTINGS_BODY_STYLE}>
            <div className="cb-hint" style={{ marginBottom: 8 }}>
              Records supported screen-lock and sleep/inactive-browser periods for the authorised Audit report. Turning this off stops new audit events from being recorded.
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ fontSize: 13.5, fontWeight: 600 }}>
                Status: {inactivityAuditEnabled == null ? "Loading..." : inactivityAuditEnabled ? "Enabled" : "Disabled"}
              </span>
              <button
                className={`cb-btn cb-btn-sm ${inactivityAuditEnabled ? "" : "cb-btn-primary"}`}
                disabled={savingInactivityAudit || inactivityAuditEnabled == null}
                onClick={toggleInactivityAudit}
              >
                {savingInactivityAudit ? "Saving..." : inactivityAuditEnabled ? "Turn off" : "Turn on"}
              </button>
            </div>
          </div>
        </div>
      )}

      {(realIsSuperAdmin && viewMode === "super_admin" || effectiveIsAdmin && (realIsSuperAdmin ? demoAdminPermissions.includes(ACCESS_PERMISSION.PERSPECTIVES) : hasAdditionalPermission(currentUser, ACCESS_PERMISSION.PERSPECTIVES))) && <PerspectiveManager demoReadOnly={realIsSuperAdmin && viewMode !== "super_admin"} />}
      {(realIsSuperAdmin && viewMode === "super_admin" || effectiveIsAdmin && (realIsSuperAdmin ? demoAdminPermissions.includes(ACCESS_PERMISSION.BIRTHDAY_WISHES) : hasAdditionalPermission(currentUser, ACCESS_PERMISSION.BIRTHDAY_WISHES))) && <BirthdayWishManager demoReadOnly={realIsSuperAdmin && viewMode !== "super_admin"} />}
      {(realIsSuperAdmin && viewMode === "super_admin" || effectiveIsAdmin && (realIsSuperAdmin ? demoAdminPermissions.includes(ACCESS_PERMISSION.SEASONAL) : hasAdditionalPermission(currentUser, ACCESS_PERMISSION.SEASONAL))) && <SeasonalSettings user={currentUser} workspaceId={activeWorkspaceId} demoReadOnly={realIsSuperAdmin && viewMode !== "super_admin"}/>}
      {effectiveIsAdmin && (
        <div className="cb-tmpl-card" style={SETTINGS_CARD_STYLE}>
          <div className="cb-tmpl-head" style={SETTINGS_HEAD_STYLE}>
            <div>
              <div className="cb-tmpl-field">Diagnostics</div>
              <div className="cb-tmpl-name">Time tracking check</div>
            </div>
          </div>
          <div style={SETTINGS_BODY_STYLE}>
            <div className="cb-hint" style={{ marginBottom: 8 }}>
              Finds any task whose tracked time is stuck growing because of a leftover unclosed period from before a recent fix. Fixing one only ever shortens its time to what was actually tracked, never lengthens it.
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button className="cb-btn cb-btn-sm" disabled={scanning} onClick={runScan}>
                {scanning ? "Scanning..." : "Scan for issues"}
              </button>
              {((realIsSuperAdmin && viewMode === "super_admin") || (effectiveIsAdmin && (realIsSuperAdmin ? demoAdminPermissions.includes(ACCESS_PERMISSION.BIRTHDAY_WISHES) : hasAdditionalPermission(currentUser, ACCESS_PERMISSION.BIRTHDAY_WISHES)))) && onPreviewBirthday && <button type="button" className="cb-btn cb-btn-sm" onClick={onPreviewBirthday}>Preview Birthday Celebration</button>}
              {((realIsSuperAdmin && viewMode === "super_admin") || (effectiveIsAdmin && (realIsSuperAdmin ? demoAdminPermissions.includes(ACCESS_PERMISSION.SEASONAL) : hasAdditionalPermission(currentUser, ACCESS_PERMISSION.SEASONAL)))) && Object.entries(SEASONS).map(([id, item]) => <button type="button" key={id} className="cb-btn cb-btn-sm" onClick={() => onPreviewSeasonal?.(id)}>Preview {item.label}</button>)}
              {((realIsSuperAdmin && viewMode === "super_admin") || (effectiveIsAdmin && (realIsSuperAdmin ? demoAdminPermissions.includes(ACCESS_PERMISSION.SEASONAL) : hasAdditionalPermission(currentUser, ACCESS_PERMISSION.SEASONAL)))) && <button type="button" className="cb-btn cb-btn-sm" onClick={() => onPreviewSeasonal?.("snow")}>Preview Snowfall</button>}
              {realIsSuperAdmin && viewMode === "super_admin" && onTestForgottenRecovery && (
                <button type="button" className="cb-btn cb-btn-sm" onClick={onTestForgottenRecovery}>
                  Test forgotten time recovery
                </button>
              )}
            </div>
            {error && <div className="cb-error" style={{ marginTop: 10 }}>{error}</div>}
            {scanResults && scanResults.length === 0 && Object.keys(repairResults).length === 0 && (
              <div className="cb-hint" style={{ marginTop: 10 }}>No issues found.</div>
            )}
            {scanResults && scanResults.length > 0 && (
              <div style={{ marginTop: 12 }}>
                {scanResults.map((t) => (
                  <div key={t.id} className="cb-client-account-row">
                    <div>
                      <div style={{ fontSize: 13.5, fontWeight: 500 }}>{t.client_name}: {t.name}</div>
                      <div className="cb-hint">
                        {t.status}, currently showing {t.current_elapsed_hours}h, {t.orphaned_segment_count} stuck period{t.orphaned_segment_count === 1 ? "" : "s"}
                      </div>
                    </div>
                    <button className="cb-btn cb-btn-sm cb-btn-primary" disabled={repairingId === t.id} onClick={() => repairTask(t.id)}>
                      {repairingId === t.id ? "Fixing..." : "Fix"}
                    </button>
                  </div>
                ))}
              </div>
            )}
            {Object.entries(repairResults).map(([taskId, result]) => (
              <div key={taskId} className="cb-hint" style={{ marginTop: 8, color: "var(--green)" }}>
                Fixed: {result.before_hours}h corrected to {result.after_hours}h.
              </div>
            ))}
          </div>
        </div>
      )}
      </div>
      {!platformSettingsReady && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: 72,
            bottom: 0,
            zIndex: 20,
            background: "var(--bg)",
            pointerEvents: "auto",
            paddingTop: 2,
          }}
        >
          <div className="cb-tmpl-card" style={SETTINGS_CARD_STYLE}>
            <div className="cb-tmpl-head" style={{ ...SETTINGS_HEAD_STYLE, minHeight: 50 }}>
              <div style={{ width: "100%", display: "grid", gap: 8 }}>
                <div style={{ height: 11, width: 120, borderRadius: 999, background: "var(--border)", opacity: 0.55 }} />
                <div style={{ height: 16, width: 92, borderRadius: 999, background: "var(--border)", opacity: 0.55 }} />
              </div>
            </div>
            <div style={SETTINGS_BODY_STYLE}>
              <SettingsLoadingBlock rows={4} minHeight={142} />
            </div>
          </div>
          <div className="cb-tmpl-card" style={SETTINGS_CARD_STYLE}>
            <div className="cb-tmpl-head" style={{ ...SETTINGS_HEAD_STYLE, minHeight: 50 }}>
              <div style={{ width: "100%", display: "grid", gap: 8 }}>
                <div style={{ height: 11, width: 105, borderRadius: 999, background: "var(--border)", opacity: 0.55 }} />
                <div style={{ height: 16, width: 118, borderRadius: 999, background: "var(--border)", opacity: 0.55 }} />
              </div>
            </div>
            <div style={SETTINGS_BODY_STYLE}>
              <SettingsLoadingBlock rows={5} minHeight={198} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Templates({ templates, isAdmin, roles, taskTypes, trackedMetrics, onAddTask, onUpdateTask, onDeleteTask, onMoveTask, onDeleteTemplate, onAddTemplate, onRenameTemplate }) {
  const [showNew, setShowNew] = useState(false);
  const [field, setField] = useState("");
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [sortOrder, setSortOrder] = useState("asc");
  const [selectedId, setSelectedId] = useState("");
  const [openedIds, setOpenedIds] = useState([]);
  const [editRequest, setEditRequest] = useState(null);
  const pageRef = useRef(null);
  const directoryScroll = useRef(0);
  const returnFocus = useRef(null);
  const previousDetail = useRef("");
  const selected = templates.find(t => t.id === selectedId);

  function openTemplate(id, edit = false, trigger = null) {
    const scroller = pageRef.current?.closest(".cb-content");
    directoryScroll.current = scroller?.scrollTop || 0;
    returnFocus.current = trigger;
    setOpenedIds(ids => ids.includes(id) ? ids : [...ids,id]);
    setEditRequest(edit ? {id} : null);
    setSelectedId(id);
  }
  function backToTemplates() {
    setEditRequest(null);
    setSelectedId("");
  }
  useLayoutEffect(() => {
    const scroller = pageRef.current?.closest(".cb-content");
    if (selected) {
      if (scroller) scroller.scrollTop = 0;
      pageRef.current?.querySelector(".cb-template-detail-page:not([hidden]) [data-template-detail-title]")?.focus({preventScroll:true});
    } else if (previousDetail.current) {
      if (scroller) scroller.scrollTop = directoryScroll.current;
      if (returnFocus.current?.isConnected) returnFocus.current.focus({preventScroll:true});
    }
    previousDetail.current = selected?.id || "";
  }, [selected?.id]);
  useEffect(() => {
    if (selectedId && !selected) backToTemplates();
  }, [selectedId, selected]);

  const sortedTemplates = useMemo(() => [...templates].sort((a,b) =>
    (sortOrder === "desc" ? -1 : 1) * String(a.name || "").localeCompare(String(b.name || ""), undefined, { sensitivity: "base" })
  ), [templates, sortOrder]);
  const categories = useMemo(() => [...new Set(templates.map(t => t.category).filter(Boolean))].sort((a,b) => a.localeCompare(b)), [templates]);
  const visibleIds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return new Set(templates.filter(t =>
      (!q || String(t.name || "").toLowerCase().includes(q) || String(t.field || "").toLowerCase().includes(q)) &&
      (!categoryFilter || (categoryFilter === "fallback" ? !t.category : `category:${t.category}` === categoryFilter))
    ).map(t => t.id));
  }, [templates, searchQuery, categoryFilter]);

  async function submitNew(e) {
    e.preventDefault();
    if (!field.trim() || !name.trim()) return;
    await onAddTemplate(field.trim(), name.trim(), category);
    setField(""); setName(""); setCategory(""); setShowNew(false);
  }

  return (
    <div ref={pageRef} style={{ position: "relative" }}>
      <div hidden={!!selected} className="cb-template-directory">
      <div className="cb-page-head">
        <div>
          <div className="cb-page-title cb-serif">Templates</div>
          <div className="cb-page-sub">Manage standard task lists for your work.</div>
        </div>
        {isAdmin && (
          <button className="cb-btn cb-btn-primary" onClick={() => setShowNew((v) => !v)}><Plus size={15} />New template</button>
        )}
      </div>

      {showNew && isAdmin && (
        <form className="cb-tmpl-card" onSubmit={submitNew} style={{ padding: 16 }}>
          <div className="cb-field-row">
            <div className="cb-field">
              <label className="cb-label">Field</label>
              <input spellCheck={false} lang="en" className="cb-input" placeholder="e.g. Corporation Tax Return" value={field} onChange={(e) => setField(e.target.value)} autoFocus />
            </div>
            <div className="cb-field">
              <label className="cb-label">Template name</label>
              <input spellCheck={false} lang="en" className="cb-input" placeholder="e.g. CT1" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
          </div>
          <div className="cb-field" style={{ marginTop: 10 }}>
            <label className="cb-label">Main category <span style={{ fontWeight: 400, color: "var(--ink-soft)" }}>(optional)</span></label>
            <select className="cb-select" value={category} onChange={(e) => setCategory(e.target.value)} style={{ maxWidth: 320 }}>
              <option value="">Use each task's Task Type</option>
              {TEMPLATE_CATEGORY_OPTIONS.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <div className="cb-hint" style={{ marginTop: 5 }}>Insights uses this category when selected. If left blank, it uses each task's Task Type.</div>
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <button type="button" className="cb-btn cb-btn-ghost" onClick={() => setShowNew(false)}>Cancel</button>
            <button type="submit" className="cb-btn cb-btn-primary">Create</button>
          </div>
        </form>
      )}

      <div className="cb-client-toolbar cb-template-toolbar">
        <div className="cb-client-search">
          <Search size={15} />
          <input spellCheck={false} lang="en" className="cb-input" aria-label="Search templates" placeholder="Search templates by name or field..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
        </div>
        <select className="cb-input" aria-label="Main category filter" value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}>
          <option value="">All categories</option>
          {categories.map(c => <option key={c} value={`category:${c}`}>{c}</option>)}
          <option value="fallback">Use task types</option>
        </select>
        <select className="cb-input" aria-label="Template sort order" value={sortOrder} onChange={e => setSortOrder(e.target.value)}>
          <option value="asc">Name: A–Z</option><option value="desc">Name: Z–A</option>
        </select>
        <span className="cb-client-count">{visibleIds.size === templates.length ? templates.length : `${visibleIds.size} of ${templates.length}`} template{templates.length === 1 ? "" : "s"}</span>
      </div>
      <div className="cb-table-wrap">
        <table className="cb-table cb-template-table">
          <thead><tr><th scope="col" aria-sort={sortOrder === "asc" ? "ascending" : "descending"}>Template name</th><th scope="col">Main category</th><th scope="col" className="num">Tasks</th><th scope="col" aria-label="Actions" /></tr></thead>
          <tbody>
            {sortedTemplates.filter(t => visibleIds.has(t.id)).map(t => (
              <tr key={t.id} className="cb-template-summary" onClick={e => openTemplate(t.id, false, e.currentTarget.querySelector(".cb-template-name-button"))}>
                <td><button type="button" className="cb-template-name-button" onClick={e => { e.stopPropagation(); openTemplate(t.id,false,e.currentTarget); }}>
                  <span className="cb-template-icon"><ListTree size={16} /></span><span><strong>{t.name}</strong>
                    {String(t.field || "").trim().toLowerCase() !== String(t.name || "").trim().toLowerCase() && t.field && <small>{t.field}</small>}
                  </span>
                </button></td>
                <td><span className={`cb-template-category ${t.category ? "" : "cb-template-category-fallback"}`}>{t.category || "Use task types"}</span></td>
                <td className="num cb-mono">{t.tasks.length}</td>
                <td><div className="cb-template-row-actions">
                  {isAdmin && <button type="button" className="cb-icon-btn" title="Edit template details" aria-label={`Edit template ${t.name}`} onClick={e => { e.stopPropagation(); openTemplate(t.id,true,e.currentTarget); }}><Edit3 size={14} /></button>}
                  <button type="button" className="cb-template-view-button" aria-label={`View tasks for ${t.name}`} onClick={e => { e.stopPropagation(); openTemplate(t.id,false,e.currentTarget); }}>View tasks <ChevronRight size={15} /></button>
                </div></td>
              </tr>
            ))}
            {!visibleIds.size && <tr><td colSpan={4}><div className="cb-empty">{templates.length ? "No templates match your search or filters." : "No templates yet."}</div></td></tr>}
          </tbody>
        </table>
      </div>
      </div>
      {templates.filter(t => openedIds.includes(t.id)).map(t => (
        <TemplateEditor key={t.id} template={t} active={selected?.id === t.id} editRequest={editRequest?.id === t.id ? editRequest : null}
          onBack={backToTemplates} isAdmin={isAdmin} roles={roles} taskTypes={taskTypes} trackedMetrics={trackedMetrics}
          onAddTask={onAddTask} onUpdateTask={onUpdateTask} onDeleteTask={onDeleteTask} onMoveTask={onMoveTask}
          onDeleteTemplate={onDeleteTemplate} onRenameTemplate={onRenameTemplate} />
      ))}
    </div>
  );
}

function ClientDialog({ title, onClose, drawer = false, children }) {
  const panelRef = useRef(null);
  const closeRef = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    closeRef.current?.focus();
    return () => { if (previous?.isConnected) previous.focus(); };
  }, []);
  function handleKeyDown(e) {
    if (e.key === "Escape") { e.stopPropagation(); onClose(); }
    if (e.key !== "Tab") return;
    const focusable = Array.from(panelRef.current?.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex="0"]') || []).filter(el => el.getClientRects().length);
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
  }
  return (
    <div className={`cb-overlay ${drawer ? "cb-client-drawer-overlay" : ""}`} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={panelRef} className={drawer ? "cb-client-drawer" : "cb-modal"} role="dialog" aria-modal="true" aria-label={title} onKeyDown={handleKeyDown}>
        <div className="cb-modal-head">
          <div className="cb-modal-title">{title}</div>
          <button type="button" ref={closeRef} className="cb-icon-btn" aria-label="Close" onClick={onClose}><X size={18} /></button>
        </div>
        <div className={drawer ? "cb-client-drawer-body" : "cb-modal-body"}>{children}</div>
      </div>
    </div>
  );
}

function ClientDetail({ client, taskCount, bankAccounts, isAdmin, canAssignPod, pods = [], onAssignPod, allClients, onUpdateClient, onDeleteClient, onAddAccount, onDeleteAccount, onMergeClients, onClose }) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [isEditingName, setIsEditingName] = useState(false);
  const [editedName, setEditedName] = useState(client.name);
  const [editedCode, setEditedCode] = useState(client.code || "");
  const [renaming, setRenaming] = useState(false);
  const [showMerge, setShowMerge] = useState(false);
  const [mergeTargetId, setMergeTargetId] = useState("");
  const [merging, setMerging] = useState(false);

  function startEditingName(e) {
    e.stopPropagation();
    setEditedName(client.name);
    setEditedCode(client.code || "");
    setIsEditingName(true);
  }

  async function saveClientName() {
    const trimmedName = editedName.trim();
    const trimmedCode = editedCode.trim();
    if (!trimmedName) {
      setError("Enter a client name");
      return;
    }
    if (!trimmedCode) {
      setError("Client code is required");
      return;
    }
    if (trimmedName === client.name && trimmedCode === (client.code || "")) {
      setIsEditingName(false);
      return;
    }
    setRenaming(true);
    try {
      await onUpdateClient(client.id, trimmedName, trimmedCode);
      setIsEditingName(false);
    } catch (err) {
      setError(err.message);
      setTimeout(() => setError(""), 4000);
    } finally {
      setRenaming(false);
    }
  }

  async function handleMerge() {
    if (!mergeTargetId) return;
    const target = allClients.find((c) => c.id === mergeTargetId);
    if (!window.confirm(`Merge "${target.name}" into "${client.name}"? Every task and bank account from "${target.name}" will move to "${client.name}", and "${target.name}" will be deleted. This cannot be undone.`)) {
      return;
    }
    setMerging(true);
    try {
      await onMergeClients(client.id, mergeTargetId);
      setShowMerge(false);
      setMergeTargetId("");
    } catch (err) {
      setError(err.message);
      setTimeout(() => setError(""), 4000);
    } finally {
      setMerging(false);
    }
  }

  async function submitAccount(e) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await onAddAccount(client.id, name);
      setName("");
    } catch (err) {
      setError(err.message);
      setTimeout(() => setError(""), 4000);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteClient() {
    try {
      await onDeleteClient(client.id);
    } catch (err) {
      setError(err.message);
      setTimeout(() => setError(""), 4000);
    }
  }

  async function handleDeleteAccount(id) {
    try {
      await onDeleteAccount(id);
    } catch (err) {
      setError(err.message);
      setTimeout(() => setError(""), 4000);
    }
  }

  return (
    <ClientDialog title="Client details" onClose={onClose} drawer>
      {isEditingName ? (
        <div className="cb-client-edit-form">
          <label>
            <span className="cb-label">Client name</span>
            <input spellCheck={false} lang="en"
              className="cb-input" value={editedName}
              onChange={(e) => setEditedName(e.target.value)} autoFocus placeholder="Client name"
              onKeyDown={(e) => { if (e.key === "Enter") saveClientName(); if (e.key === "Escape") { e.stopPropagation(); setIsEditingName(false); } }}
            />
          </label>
          <label>
            <span className="cb-label">Client code</span>
            <input spellCheck={false} lang="en"
              className="cb-input" value={editedCode}
              onChange={(e) => setEditedCode(e.target.value)} placeholder="Client code"
              onKeyDown={(e) => { if (e.key === "Enter") saveClientName(); if (e.key === "Escape") { e.stopPropagation(); setIsEditingName(false); } }}
            />
          </label>
          {error && <div className="cb-error" role="alert">{error}</div>}
          <div className="cb-client-edit-actions">
            <button type="button" className="cb-btn" disabled={renaming} onClick={() => setIsEditingName(false)}>Cancel</button>
            <button type="button" className="cb-btn cb-btn-primary" disabled={renaming} onClick={saveClientName}>Save</button>
          </div>
        </div>
      ) : (
        <div className="cb-client-profile">
          <div className="cb-client-profile-name">
            <div className="cb-client-avatar"><Building2 size={22} /></div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="cb-client-name">{client.name}</div>
              <div className="cb-hint">{client.code || "Code missing"}</div>
            </div>
            {isAdmin && <button type="button" className="cb-btn cb-btn-sm" onClick={startEditingName}><Edit3 size={13} />Edit</button>}
          </div>
          <div className="cb-client-metrics">
            <div><strong>{taskCount}</strong><span>Tasks tracked</span></div>
            <div><strong>{bankAccounts.length}</strong><span>Bank accounts</span></div>
          </div>
        </div>
      )}
        <div className="cb-client-drawer-section">
          <div className="cb-client-section-title">Client pod</div>
          {canAssignPod ? <select className="cb-input" aria-label="Client pod" value={client.pod_id || ""} onChange={async (e) => { try { await onAssignPod(client.id, e.target.value); } catch (err) { setError(err.message); } }} style={{ maxWidth: 280, marginBottom: 12 }}>
            <option value="">Unassigned (report restricted)</option>
            {pods.map((pod) => <option key={pod.id} value={pod.id}>{pod.name}</option>)}
          </select> : <div className="cb-hint" style={{ marginBottom: 12 }}>{pods.find((pod) => pod.id === client.pod_id)?.name || "Unassigned"}</div>}
          <div className="cb-client-section-title cb-client-bank-title">Bank accounts</div>
          {bankAccounts.length === 0 && <div className="cb-hint" style={{ marginBottom: 8 }}>No bank accounts added yet.</div>}
          {bankAccounts.map((a) => (
            <div key={a.id} className="cb-client-account-row">
              <div style={{ fontSize: 13.5 }}>{a.name}</div>
              {isAdmin && (
                <button className="cb-icon-btn cb-btn-danger" aria-label={`Delete bank account ${a.name}`} onClick={() => handleDeleteAccount(a.id)}><Trash2 size={13} /></button>
              )}
            </div>
          ))}
          <form onSubmit={submitAccount} style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <input spellCheck={false} lang="en" className="cb-input" aria-label="Bank account name" placeholder="Bank account name" value={name} onChange={(e) => setName(e.target.value)} />
            <button type="submit" className="cb-btn cb-btn-sm" disabled={busy} style={{ flexShrink: 0 }}><Plus size={13} />Add bank account</button>
          </form>
          {isAdmin && (
            <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--line)" }}>
              {!showMerge ? (
                <button className="cb-btn cb-btn-sm cb-btn-ghost" onClick={() => setShowMerge(true)}>Merge a duplicate into this client</button>
              ) : (
                <div>
                  <div className="cb-hint" style={{ marginBottom: 6 }}>
                    Pick the duplicate client to absorb. Every task and bank account from it moves here, and it gets deleted.
                  </div>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <div style={{ width: 240 }}>
                      <SearchableSelect
                        options={allClients.filter((c) => c.id !== client.id)} value={mergeTargetId} onChange={setMergeTargetId}
                        placeholder="Search for the duplicate..." getLabel={(c) => c.name} getSecondary={(c) => c.code || ""}
                      />
                    </div>
                    <button className="cb-btn cb-btn-sm cb-btn-danger" disabled={!mergeTargetId || merging} onClick={handleMerge}>
                      {merging ? "Merging..." : "Merge"}
                    </button>
                    <button className="cb-btn cb-btn-sm cb-btn-ghost" disabled={merging} onClick={() => { setShowMerge(false); setMergeTargetId(""); }}>Cancel</button>
                  </div>
                </div>
              )}
            </div>
          )}
          {isAdmin && (
            <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--line)" }}>
              <button
                className="cb-btn cb-btn-sm cb-btn-danger"
                title={taskCount > 0 ? "This client has tracked tasks" : "Delete client"}
                disabled={taskCount > 0}
                onClick={handleDeleteClient}
              >
                <Trash2 size={13} />Delete client
              </button>
            </div>
          )}
          {error && <div className="cb-error" style={{ marginTop: 6 }}>{error}</div>}
        </div>
    </ClientDialog>
  );
}

function parseClientImportCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const source = String(text || "").replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (ch !== "\r") cell += ch;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

function ClientImportModal({ onClose, onImport }) {
  const [fileName, setFileName] = useState("");
  const [parsedRows, setParsedRows] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function downloadTemplate() {
    const csv = "Client name,Client code,Bank account 1,Bank account 2,Bank account 3\r\n";
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "clockbook-client-import-template.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function readFile(file) {
    setError("");
    setParsedRows([]);
    setFileName(file?.name || "");
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".csv")) {
      setError("Please choose a CSV file.");
      return;
    }
    try {
      const matrix = parseClientImportCsv(await file.text());
      if (matrix.length === 0) throw new Error("The CSV is empty.");
      const headers = matrix[0].map((h) => String(h || "").trim().toLowerCase());
      const nameIndex = headers.indexOf("client name");
      const codeIndex = headers.indexOf("client code");
      const accountIndexes = headers
        .map((h, index) => ({ h, index }))
        .filter(({ h }) => /^bank account\s+\d+$/.test(h))
        .map(({ index }) => index);
      if (nameIndex < 0 || codeIndex < 0) {
        throw new Error('The CSV must contain "Client name" and "Client code" columns.');
      }
      const output = [];
      const codeRows = new Map();
      for (let i = 1; i < matrix.length; i += 1) {
        const raw = matrix[i];
        if (raw.every((value) => !String(value || "").trim())) continue;
        const rowNumber = i + 1;
        const name = String(raw[nameIndex] || "").trim();
        const code = String(raw[codeIndex] || "").trim().toUpperCase();
        if (!name) throw new Error(`Row ${rowNumber}: Client name is required.`);
        if (!code) throw new Error(`Row ${rowNumber}: Client code is required.`);
        const duplicateRow = codeRows.get(code.toLowerCase());
        if (duplicateRow) throw new Error(`Rows ${duplicateRow} and ${rowNumber}: Client code ${code} is duplicated.`);
        codeRows.set(code.toLowerCase(), rowNumber);
        const bank_accounts = accountIndexes
          .map((index) => String(raw[index] || "").trim())
          .filter(Boolean);
        output.push({ name, code, bank_accounts });
      }
      if (output.length === 0) throw new Error("The CSV does not contain any client rows.");
      setParsedRows(output);
    } catch (err) {
      setError(err.message || "Could not read the CSV file.");
    }
  }

  async function submitImport() {
    if (!parsedRows.length || busy) return;
    try {
      setBusy(true);
      setError("");
      await onImport(parsedRows);
      onClose();
    } catch (err) {
      setError(err.message || "Import failed.");
      setBusy(false);
    }
  }

  const accountCount = parsedRows.reduce((total, row) => total + row.bank_accounts.length, 0);

  return (
    <div className="cb-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="cb-modal" style={{ maxWidth: 620 }}>
        <div className="cb-modal-head">
          <div className="cb-modal-title">Import clients</div>
          <button className="cb-icon-btn" onClick={onClose} disabled={busy}><X size={16} /></button>
        </div>
        <div className="cb-modal-body">
          <div style={{ fontSize: 14, lineHeight: 1.55, color: "var(--ink-soft)", marginBottom: 16 }}>
            Use the ClockBook CSV template. Client name and client code are required. Bank account columns are optional; add more columns as Bank account 4, Bank account 5, and so on if needed.
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
            <button type="button" className="cb-btn" onClick={downloadTemplate}><Download size={14} />Download template</button>
            <label className="cb-btn cb-btn-primary" style={{ cursor: busy ? "default" : "pointer" }}>
              <FileSpreadsheet size={14} />Choose CSV
              <input type="file" accept=".csv,text/csv" disabled={busy} onChange={(e) => readFile(e.target.files?.[0])} style={{ display: "none" }} />
            </label>
          </div>

          {fileName && <div className="cb-hint" style={{ marginBottom: 10 }}>Selected file: {fileName}</div>}
          {error && <div className="cb-error" style={{ marginBottom: 12 }}>{error}</div>}

          {parsedRows.length > 0 && (
            <div style={{ border: "1px solid var(--line)", borderRadius: 8, overflow: "hidden" }}>
              <div style={{ padding: "10px 12px", background: "var(--surface-soft)", fontSize: 13, fontWeight: 600 }}>
                {parsedRows.length} client{parsedRows.length === 1 ? "" : "s"} ready to import · {accountCount} bank account{accountCount === 1 ? "" : "s"}
              </div>
              <div style={{ maxHeight: 230, overflow: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ textAlign: "left" }}>
                      <th style={{ padding: "8px 12px", borderBottom: "1px solid var(--line)" }}>Client</th>
                      <th style={{ padding: "8px 12px", borderBottom: "1px solid var(--line)", width: 130 }}>Code</th>
                      <th style={{ padding: "8px 12px", borderBottom: "1px solid var(--line)" }}>Bank accounts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsedRows.slice(0, 20).map((row, index) => (
                      <tr key={`${row.code}-${index}`}>
                        <td style={{ padding: "8px 12px", borderBottom: "1px solid var(--line)" }}>{row.name}</td>
                        <td style={{ padding: "8px 12px", borderBottom: "1px solid var(--line)", fontWeight: 600 }}>{row.code}</td>
                        <td style={{ padding: "8px 12px", borderBottom: "1px solid var(--line)", color: "var(--ink-soft)" }}>{row.bank_accounts.join(", ") || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {parsedRows.length > 20 && <div className="cb-hint" style={{ padding: "9px 12px" }}>Showing the first 20 rows.</div>}
              </div>
            </div>
          )}
        </div>
        <div className="cb-modal-foot">
          <button type="button" className="cb-btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className="cb-btn cb-btn-primary" onClick={submitImport} disabled={!parsedRows.length || busy}>
            {busy ? "Importing..." : `Import${parsedRows.length ? ` ${parsedRows.length} clients` : ""}`}
          </button>
        </div>
      </div>
    </div>
  );
}

function Clients({ clients, tasks, bankAccounts, pods = [], isAdmin, canAssignPod = false, onAssignPod, onAdd, onImport, onUpdate, onDelete, onAddAccount, onDeleteAccount, onMergeClients, karbonSetup = null }) {
  const [name, setName] = useState(karbonSetup?.kind === "client" ? karbonSetup.name : "");
  const [code, setCode] = useState(karbonSetup?.kind === "client" ? karbonSetup.code : "");
  const [searchQuery, setSearchQuery] = useState(karbonSetup?.code || "");
  const [showImport, setShowImport] = useState(false);
  const [error, setError] = useState("");
  const [showAdd, setShowAdd] = useState(karbonSetup?.kind === "client");
  const [sortOrder, setSortOrder] = useState("asc");
  const [codeFilter, setCodeFilter] = useState("all");
  // null allows Karbon to open the matching client automatically; "" is an explicit close.
  const [selectedId, setSelectedId] = useState(null);
  const [adding, setAdding] = useState(false);
  const autoClient = karbonSetup && clients.find(c => String(c.code || "").trim().toUpperCase() === karbonSetup.code);
  const selected = clients.find(c => c.id === (selectedId === null ? autoClient?.id : selectedId));
  const showPod = isAdmin || canAssignPod;
  const taskCounts = useMemo(() => {
    const counts = new Map();
    for (const task of tasks) counts.set(task.client_id, (counts.get(task.client_id) || 0) + 1);
    return counts;
  }, [tasks]);
  const accountsByClient = useMemo(() => {
    const groups = new Map();
    for (const account of bankAccounts) {
      if (!groups.has(account.client_id)) groups.set(account.client_id, []);
      groups.get(account.client_id).push(account);
    }
    return groups;
  }, [bankAccounts]);

  const visibleClients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...clients]
      .sort((a, b) => (sortOrder === "desc" ? -1 : 1) * (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" }))
      .filter(c => codeFilter !== "missing" || !String(c.code || "").trim())
      .filter((c) => !q || (c.name || "").toLowerCase().includes(q) || (c.code || "").toLowerCase().includes(q));
  }, [clients, searchQuery, sortOrder, codeFilter]);

  async function submit(e) {
    e.preventDefault();
    if (!name.trim()) { setError("Enter a client name"); return; }
    if (!code.trim()) { setError("Client code is required"); return; }
    if (adding) return;
    setAdding(true);
    try {
      await onAdd(name, code);
      setName("");
      setCode("");
      setError("");
      setShowAdd(false);
    } catch (err) {
      setError(err.message);
      setTimeout(() => setError(""), 4000);
    } finally {
      setAdding(false);
    }
  }

  return (
    <div style={{ position: "relative" }}>
      <div className="cb-page-head">
        <div>
          <div className="cb-page-title cb-serif">Clients</div>
          <div className="cb-page-sub">Manage clients, client codes and their bank accounts.</div>
        </div>
        <div className="cb-client-actions">
          {isAdmin && <button type="button" className="cb-btn" onClick={() => setShowImport(true)}><FileSpreadsheet size={14} />Import CSV</button>}
          <button type="button" className="cb-btn cb-btn-primary" onClick={() => setShowAdd(true)}><Plus size={15} />New client</button>
        </div>
      </div>
      {karbonSetup && <div className="cb-hint" style={{marginBottom: 10}}>{karbonSetup.kind === "client" ? "Review the prefilled client details and add the client. Add bank accounts if needed." : "Add the required bank accounts to the selected client."} Reopen the Karbon work item when setup is complete.</div>}
      <div className="cb-client-toolbar">
        <div className="cb-client-search">
          <Search size={15} />
          <input spellCheck={false} lang="en" className="cb-input" aria-label="Search clients" placeholder="Search clients by name or code..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
        </div>
        <select className="cb-input" aria-label="Client code filter" value={codeFilter} onChange={e => setCodeFilter(e.target.value)}>
          <option value="all">All clients</option><option value="missing">Missing code</option>
        </select>
        <select className="cb-input" aria-label="Client sort order" value={sortOrder} onChange={e => setSortOrder(e.target.value)}>
          <option value="asc">Name: A–Z</option><option value="desc">Name: Z–A</option>
        </select>
        <span className="cb-client-count">{visibleClients.length === clients.length ? clients.length : `${visibleClients.length} of ${clients.length}`} clients</span>
      </div>
      <div className="cb-table-wrap">
        <table className="cb-table cb-client-table">
          <thead><tr><th scope="col" aria-sort={sortOrder === "asc" ? "ascending" : "descending"}>Client name</th><th scope="col">Client code</th>{showPod && <th scope="col">Pod</th>}<th scope="col" className="num">Tasks tracked</th><th scope="col" className="num">Bank accounts</th><th scope="col" aria-label="Details" /></tr></thead>
          <tbody>
            {visibleClients.map(c => (
              <tr key={c.id} onClick={() => setSelectedId(c.id)}>
                <td><button type="button" className="cb-client-table-name" onClick={e => { e.stopPropagation(); setSelectedId(c.id); }}><span className="cb-client-avatar"><Building2 size={15} /></span><span>{c.name}</span></button></td>
                <td>{c.code ? <span className="cb-client-code">{c.code}</span> : <span className="cb-client-missing-code">Code missing</span>}</td>
                {showPod && <td>{pods.find(pod => pod.id === c.pod_id)?.name || "Unassigned"}</td>}
                <td className="num cb-mono">{taskCounts.get(c.id) || 0}</td>
                <td className="num cb-mono">{(accountsByClient.get(c.id) || []).length}</td>
                <td><span className="cb-client-view">View <ChevronRight size={15} /></span></td>
              </tr>
            ))}
            {!visibleClients.length && <tr><td colSpan={showPod ? 6 : 5}><div className="cb-empty">{clients.length ? "No clients match your search or filters." : "No clients yet. Add your first client."}</div></td></tr>}
          </tbody>
        </table>
      </div>
      {showAdd && <ClientDialog title="New client" onClose={() => { if (!adding) setShowAdd(false); }}>
        <form onSubmit={submit} className="cb-client-add-form">
          <label className="cb-field">Client name<input spellCheck={false} lang="en" className="cb-input" placeholder="New client name" value={name} onChange={e => setName(e.target.value)} required /></label>
          <label className="cb-field">Client code<input spellCheck={false} lang="en" className="cb-input" placeholder="Client code" value={code} onChange={e => setCode(e.target.value)} required /></label>
          {error && <div className="cb-error" role="alert">{error}</div>}
          <div className="cb-client-actions"><button type="button" className="cb-btn" disabled={adding} onClick={() => setShowAdd(false)}>Cancel</button><button type="submit" className="cb-btn cb-btn-primary" disabled={adding}>{adding ? "Adding..." : "Add client"}</button></div>
        </form>
      </ClientDialog>}
      {!showAdd && !showImport && selected && <ClientDetail
        key={selected.id} client={selected} taskCount={taskCounts.get(selected.id) || 0} bankAccounts={accountsByClient.get(selected.id) || []}
        isAdmin={isAdmin} canAssignPod={canAssignPod} pods={pods} onAssignPod={onAssignPod} allClients={clients}
        onUpdateClient={onUpdate} onDeleteClient={onDelete} onAddAccount={onAddAccount} onDeleteAccount={onDeleteAccount}
        onMergeClients={onMergeClients} onClose={() => setSelectedId("")}
      />}
      {showImport && isAdmin && <ClientImportModal onClose={() => setShowImport(false)} onImport={onImport} />}
    </div>
  );
}

function formatEventTime(iso, allDay) {
  if (allDay) return "All day";
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function formatDayHeader(iso) {
  const d = new Date(iso);
  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(d, today)) return "Today";
  if (sameDay(d, tomorrow)) return "Tomorrow";
  return d.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
}

function CalendarEventModal({ event, initialStart, initialAllDay = false, members, currentUser, onClose, onSaved, onDeleted, onTrackMeeting }) {
  const editing = !!event;
  const initialStartDate = event?.start ? new Date(event.start) : (initialStart || new Date());
  const initialEndDate = event?.end ? new Date(event.end) : new Date(initialStartDate.getTime() + 30 * 60 * 1000);
  const [summary, setSummary] = useState(event?.summary || "");
  const [allDay, setAllDay] = useState(event ? !!event.all_day : initialAllDay);
  const [startValue, setStartValue] = useState(() => {
    if (event?.all_day || (!event && initialAllDay)) {
      const d = initialStartDate;
      const pad = (n) => String(n).padStart(2, "0");
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    }
    const d = initialStartDate;
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });
  const [endValue, setEndValue] = useState(() => {
    if (event?.all_day || (!event && initialAllDay)) {
      const d = initialStartDate;
      const pad = (n) => String(n).padStart(2, "0");
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    }
    const d = initialEndDate;
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });
  const [selectedIds, setSelectedIds] = useState([]);
  const [externalGuests, setExternalGuests] = useState("");
  const [createMeet, setCreateMeet] = useState(false);
  const [inviteSearch, setInviteSearch] = useState("");
  const [availability, setAvailability] = useState(null);
  const [checkingAvailability, setCheckingAvailability] = useState(false);
  const availabilityRequestRef = useRef(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const inviteOptions = (members || []).filter(m => m.id !== currentUser?.id && (currentUser?.role !== "admin" || !currentUser?.pod_id || m.pod_id === currentUser.pod_id));
  const matchedInvitees = inviteOptions.filter(m => `${m.name || ""} ${m.email || ""}`.toLowerCase().includes(inviteSearch.trim().toLowerCase()));
  const selectedInvitees = inviteOptions.filter(m => selectedIds.includes(m.id));
  const proposedStart = !allDay && startValue ? new Date(startValue) : null;
  const proposedEnd = !allDay && endValue ? new Date(endValue) : null;
  const validSlot = proposedStart && proposedEnd && Number.isFinite(proposedStart.getTime()) && Number.isFinite(proposedEnd.getTime()) && proposedEnd > proposedStart;
  const slotKey = `${startValue}|${endValue}|${allDay}|${selectedIds.join(",")}`;
  useEffect(() => { availabilityRequestRef.current += 1; setAvailability(null); setCheckingAvailability(false); }, [slotKey]);
  function inviteeMeetingTime(member) {
    if (!validSlot) return "Select valid meeting times";
    const zone = member.timezone_name;
    if (!zone) return "Time zone not configured";
    try {
      const fmt = new Intl.DateTimeFormat(undefined, { timeZone: zone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
      return `${fmt.format(proposedStart)} – ${fmt.format(proposedEnd)}`;
    } catch (_) { return "Time zone unavailable"; }
  }
  async function checkScheduledAvailability() {
    if (!validSlot || !selectedIds.length) return;
    const requestId = ++availabilityRequestRef.current;
    setCheckingAvailability(true);
    setAvailability(null);
    try {
      const response = await api.checkCalendarAvailability({ attendee_member_ids: selectedIds, start: proposedStart.toISOString(), end: proposedEnd.toISOString() });
      if (requestId === availabilityRequestRef.current) setAvailability(response);
    } catch (err) {
      if (requestId === availabilityRequestRef.current) setAvailability({ error: err.message || "Calendar availability could not be checked" });
    } finally {
      if (requestId === availabilityRequestRef.current) setCheckingAvailability(false);
    }
  }

  function toggleMember(id) {
    setSelectedIds((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);
  }

  async function save() {
    if (!summary.trim()) { setError("Event name is required"); return; }
    setBusy(true);
    setError("");
    try {
      if (editing) {
        let start;
        let end;
        if (allDay) {
          start = `${startValue}T00:00:00Z`;
          const endDate = new Date(`${startValue}T00:00:00`);
          endDate.setDate(endDate.getDate() + 1);
          end = endDate.toISOString();
        } else {
          start = new Date(startValue).toISOString();
          end = new Date(endValue).toISOString();
          if (new Date(end).getTime() <= new Date(start).getTime()) throw new Error("End time must be after start time");
        }
        await api.updateCalendarEvent(event.id, { summary: summary.trim(), start, end, all_day: allDay });
      } else {
        let start;
        let end;
        if (allDay) {
          start = `${startValue}T00:00:00Z`;
          const endDate = new Date(`${startValue}T00:00:00`);
          endDate.setDate(endDate.getDate() + 1);
          end = endDate.toISOString();
        } else {
          start = new Date(startValue).toISOString();
          end = new Date(endValue).toISOString();
          if (new Date(end).getTime() <= new Date(start).getTime()) throw new Error("End time must be after start time");
        }
        const external_emails = externalGuests.split(",").map((x) => x.trim()).filter(Boolean);
        await api.createCalendarEvent({
          summary: summary.trim(), start, end, all_day: allDay,
          attendee_member_ids: selectedIds, external_emails, create_meet: createMeet,
        });
      }
      await onSaved();
      onClose();
    } catch (err) {
      setError(err.message || "Could not save the calendar event");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!event || !window.confirm(`Delete “${event.summary}” from Google Calendar?`)) return;
    setBusy(true);
    setError("");
    try {
      await api.deleteCalendarEvent(event.id);
      await onDeleted();
      onClose();
    } catch (err) {
      setError(err.message || "Could not delete the calendar event");
    } finally {
      setBusy(false);
    }
  }

  function toggleAllDay(next) {
    setAllDay(next);
    if (next) {
      const d = new Date(startValue);
      const pad = (n) => String(n).padStart(2, "0");
      setStartValue(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
      setEndValue(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
    } else {
      const d = new Date(`${startValue}T09:00:00`);
      const e = new Date(d.getTime() + 30 * 60 * 1000);
      const pad = (n) => String(n).padStart(2, "0");
      const fmt = (x) => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`;
      setStartValue(fmt(d)); setEndValue(fmt(e));
    }
  }

  return (
    <div className="cb-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="cb-modal" style={{ maxWidth: 620 }}>
        <div className="cb-modal-head">
          <div className="cb-modal-title"><CalendarIcon size={17} /> {editing ? "Edit event" : "New event"}</div>
          <button className="cb-icon-btn" disabled={busy} onClick={onClose}><X size={16} /></button>
        </div>
        <div className="cb-modal-body">
          <div className="cb-field">
            <label className="cb-label">Event name</label>
            <input spellCheck={false} lang="en" className="cb-input" value={summary} onChange={(e) => setSummary(e.target.value)} autoFocus placeholder="Add title" />
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14, cursor: "pointer" }}>
            <input type="checkbox" checked={allDay} onChange={(e) => toggleAllDay(e.target.checked)} />
            <span>All day</span>
          </label>
          <div style={{ display: "grid", gridTemplateColumns: allDay ? "1fr" : "1fr 1fr", gap: 12 }}>
            <div className="cb-field">
              <label className="cb-label">{allDay ? "Date" : "Starts"}</label>
              <input className="cb-input" type={allDay ? "date" : "datetime-local"} value={startValue} onChange={(e) => setStartValue(e.target.value)} />
            </div>
            {!allDay && <div className="cb-field">
              <label className="cb-label">Ends</label>
              <input className="cb-input" type="datetime-local" value={endValue} onChange={(e) => setEndValue(e.target.value)} />
            </div>}
          </div>

          {!editing && <>
            <div className="cb-field">
              <label className="cb-label">Invite Clockbook users</label>
              <input className="cb-input" type="search" value={inviteSearch} onChange={e => setInviteSearch(e.target.value)} placeholder="Search by name or email..." aria-label="Search meeting invitees" style={{marginBottom: 7}} />
              <div style={{ border: "1px solid var(--line)", borderRadius: 9, padding: 8, maxHeight: 150, overflowY: "auto" }}>
                {matchedInvitees.length === 0 && <div className="cb-hint">No matching users.</div>}
                {matchedInvitees.map((m) => (
                  <label key={m.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 4px", opacity: m.email ? 1 : 0.5 }}>
                    <input type="checkbox" disabled={!m.email} checked={selectedIds.includes(m.id)} onChange={() => toggleMember(m.id)} />
                    <span>{m.name}</span><span className="cb-hint" style={{ marginLeft: "auto" }}>{m.email || "No email"}</span>
                  </label>
                ))}
              </div>
              {selectedInvitees.length > 0 && <div style={{marginTop: 9}}>
                <div className="cb-label">Meeting time for invitees</div>
                {selectedInvitees.map(m => <div key={m.id} className="cb-hint" style={{marginBottom: 5}}>{m.name}: {inviteeMeetingTime(m)}</div>)}
                <div className="cb-hint">Times use saved employee time zones. External guests are not included.</div>
              </div>}
              {!allDay && <div style={{marginTop: 10}}>
                <button type="button" className="cb-btn cb-btn-ghost" disabled={!validSlot || selectedIds.length === 0 || checkingAvailability} onClick={checkScheduledAvailability}>
                  {checkingAvailability ? "Checking calendars..." : "Check availability"}
                </button>
                {availability && <div className="cb-hint" style={{marginTop: 8}} aria-live="polite">
                  {availability.error || (availability.members || []).map(m => `${m.name}: ${m.status === "busy" ? "Busy" : m.status === "free" ? "No conflict in checked calendar" : "Availability unknown"}`).join(" · ")}
                  {!availability.error && <div>Only calendars accessible to the organiser are checked. External guests and inaccessible calendars cannot be verified.</div>}
                </div>}
              </div>}
            </div>
            <div className="cb-field">
              <label className="cb-label">External guests</label>
              <input spellCheck={false} lang="en" className="cb-input" value={externalGuests} onChange={(e) => setExternalGuests(e.target.value)} placeholder="name@example.com, another@example.com" />
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
              <input type="checkbox" checked={createMeet} onChange={(e) => setCreateMeet(e.target.checked)} />
              <span>Create Google Meet link</span>
            </label>
          </>}

          {editing && event?.attendees?.length > 0 && (
            <div className="cb-field" style={{ marginTop: 14 }}>
              <label className="cb-label">Guests</label>
              <div className="cb-hint">{event.attendees.join(", ")}</div>
            </div>
          )}
          {editing && event?.meet_url && (
            <div style={{ marginTop: 12 }}><a className="cb-btn cb-btn-ghost" href={event.meet_url} target="_blank" rel="noreferrer"><Video size={14} />Join Google Meet</a></div>
          )}
          {error && <div className="cb-error" style={{ marginTop: 12 }}>{error}</div>}
        </div>
        <div className="cb-modal-foot" style={{ justifyContent: editing ? "space-between" : "flex-end" }}>
          {editing && <button className="cb-btn" disabled={busy} onClick={remove} style={{ color: "var(--danger)" }}><Trash2 size={14} />Delete</button>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
            {editing && event?.html_link && <a className="cb-btn cb-btn-ghost" href={event.html_link} target="_blank" rel="noreferrer">Open in Google</a>}
            {editing && event?.meet_url && onTrackMeeting && (
              <button
                type="button"
                className="cb-btn cb-btn-primary"
                disabled={busy}
                onClick={() => onTrackMeeting(event)}
                title="Start a ClockBook meeting timer for this calendar meeting"
              >
                <Video size={14} />Track meeting
              </button>
            )}
            <button className="cb-btn cb-btn-ghost" disabled={busy} onClick={onClose}>Cancel</button>
            <button className="cb-btn cb-btn-primary" disabled={busy} onClick={save}>{busy ? "Saving..." : "Save"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function CalendarPage(props) {
  return <GoogleCalendarPage {...props} EventModal={CalendarEventModal}/>;
}


function InsightsView({ members, currentUser, isAdmin, forceSelfOnly = false, pods = [], calamariConnected = false }) {
  const toDateKey = (d) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  };
  const [range, setRange] = useState("this_month");
  const [customFrom, setCustomFrom] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
  });
  const [customTo, setCustomTo] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
  const [memberId, setMemberId] = useState(currentUser?.id || "");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [capacityView, setCapacityView] = useState("person");
  const [capacityPodId, setCapacityPodId] = useState("");
  const [insightsSection, setInsightsSection] = useState("overview");
  const [clientWorkData, setClientWorkData] = useState(null);
  const [clientWorkError, setClientWorkError] = useState("");
  const [clientWorkLoading, setClientWorkLoading] = useState(false);
  const [clientWorkClientId, setClientWorkClientId] = useState("");
  const [clientWorkSearch, setClientWorkSearch] = useState("");
  const [clientWorkView, setClientWorkView] = useState("this_month");
  const [clientWorkFrom, setClientWorkFrom] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
  });
  const [clientWorkTo, setClientWorkTo] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
  const [expandedClientWorkKey, setExpandedClientWorkKey] = useState("");
  const [expandedClientWorkTaskKey, setExpandedClientWorkTaskKey] = useState("");
  const [overviewRefreshStarted, setOverviewRefreshStarted] = useState(false);

  useEffect(() => {
    if (forceSelfOnly && currentUser?.id) setMemberId(currentUser.id);
    if (!isAdmin || forceSelfOnly) setCapacityView("person");
    if (currentUser?.role !== "super_admin") setCapacityPodId("");
  }, [forceSelfOnly, currentUser?.id, currentUser?.role, isAdmin]);

  const isSuperAdmin = currentUser?.role === "super_admin";
  const sortedPods = useMemo(() => [...pods].sort((a, b) => a.name.localeCompare(b.name)), [pods]);

  useEffect(() => {
    if (!isSuperAdmin || !capacityPodId) return;
    const selectedPodStillExists = sortedPods.some((pod) => pod.id === capacityPodId);
    if (!selectedPodStillExists) setCapacityPodId("");
  }, [isSuperAdmin, capacityPodId, sortedPods]);
  const selectableMembers = useMemo(() => {
    if (!isAdmin || forceSelfOnly) return [];
    if (isSuperAdmin) return [...members].sort((a, b) => a.name.localeCompare(b.name));
    const canSeeSuperAdmins = hasAdditionalPermission(currentUser, ACCESS_PERMISSION.MANAGE_SUPER_ADMINS);
    const visible = members.filter((m) => (canSeeSuperAdmins || m.role !== "super_admin") && (m.role === "super_admin" || !currentUser?.pod_id || m.pod_id === currentUser.pod_id));
    const byId = new Map([[currentUser.id, currentUser], ...visible.map((m) => [m.id, m])]);
    return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [members, isAdmin, forceSelfOnly, isSuperAdmin, currentUser?.pod_id]);

  useEffect(() => {
    if (!currentUser?.id) return;
    if (!isAdmin || forceSelfOnly) {
      setMemberId(currentUser.id);
      return;
    }
    if (!memberId || (memberId !== currentUser.id && !selectableMembers.some((m) => m.id === memberId))) {
      setMemberId(currentUser.id);
    }
  }, [currentUser?.id, isAdmin, forceSelfOnly, selectableMembers, memberId]);

  const dates = useMemo(() => {
    const today = new Date();
    const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    if (range === "last_week") {
      const day = end.getDay();
      const daysSinceMonday = (day + 6) % 7;
      const startOfThisWeek = new Date(end);
      startOfThisWeek.setDate(end.getDate() - daysSinceMonday);
      const lastWeekEnd = new Date(startOfThisWeek);
      lastWeekEnd.setDate(startOfThisWeek.getDate() - 1);
      const lastWeekStart = new Date(lastWeekEnd);
      lastWeekStart.setDate(lastWeekEnd.getDate() - 6);
      return { from: toDateKey(lastWeekStart), to: toDateKey(lastWeekEnd) };
    }
    if (range === "week_to_date") {
      const day = end.getDay();
      const daysSinceMonday = (day + 6) % 7;
      const weekStart = new Date(end);
      weekStart.setDate(end.getDate() - daysSinceMonday);
      return { from: toDateKey(weekStart), to: toDateKey(end) };
    }
    if (range === "month_to_date") {
      return { from: toDateKey(new Date(end.getFullYear(), end.getMonth(), 1)), to: toDateKey(end) };
    }
    if (range === "year_to_date") {
      return { from: toDateKey(new Date(end.getFullYear(), 0, 1)), to: toDateKey(end) };
    }
    if (range === "this_month") {
      // Insights uses the full calendar month for planned leave/capacity.
      // Actual metrics (tracked time/utilisation) are capped at today by the backend.
      const monthEnd = new Date(end.getFullYear(), end.getMonth() + 1, 0);
      return { from: toDateKey(new Date(end.getFullYear(), end.getMonth(), 1)), to: toDateKey(monthEnd) };
    }
    if (range === "last_month") {
      return {
        from: toDateKey(new Date(end.getFullYear(), end.getMonth() - 1, 1)),
        to: toDateKey(new Date(end.getFullYear(), end.getMonth(), 0)),
      };
    }
    if (range === "custom") {
      return { from: customFrom, to: customTo };
    }
    const start = new Date(end);
    start.setDate(start.getDate() - (Number(range) - 1));
    return { from: toDateKey(start), to: toDateKey(end) };
  }, [range, customFrom, customTo]);

  const load = useCallback(async () => {
    if (!memberId) return;
    setError("");
    setIsLoading(true);
    try {
      const podId = isSuperAdmin && capacityView === "pod" ? capacityPodId : "";
      setData(await api.getInsights(memberId, dates.from, dates.to, podId));
    } catch (err) {
      setError(err.message || "Could not load insights");
      setData(null);
    } finally {
      setIsLoading(false);
    }
  }, [memberId, dates.from, dates.to, isSuperAdmin, capacityView, capacityPodId]);

  useEffect(() => {
    if (overviewRefreshStarted) load();
  }, [overviewRefreshStarted, load]);

  const refreshOverview = useCallback(() => {
    if (!overviewRefreshStarted) {
      setOverviewRefreshStarted(true);
      return;
    }
    load();
  }, [overviewRefreshStarted, load]);

  const loadClientWork = useCallback(async () => {
    if (!memberId) return;
    setClientWorkError("");
    setClientWorkLoading(true);
    try {
      const result = await api.getInsightsClientWork(
        memberId,
        clientWorkView,
        clientWorkView === "custom" ? clientWorkFrom : "",
        clientWorkView === "custom" ? clientWorkTo : "",
      );
      setClientWorkData(result);
      setClientWorkClientId((current) => {
        if (current && (result.clients || []).some((client) => client.client_id === current)) return current;
        return result.clients?.[0]?.client_id || "";
      });
    } catch (err) {
      setClientWorkError(err.message || "Could not load client work");
      setClientWorkData(null);
      setClientWorkClientId("");
    } finally {
      setClientWorkLoading(false);
    }
  }, [memberId, clientWorkView, clientWorkFrom, clientWorkTo]);

  useEffect(() => {
    if (insightsSection === "client_work") loadClientWork();
  }, [insightsSection, loadClientWork]);

  useEffect(() => {
    setClientWorkClientId("");
    setExpandedClientWorkKey("");
    setExpandedClientWorkTaskKey("");
  }, [memberId]);

  const comparisonPeriodLabel = range === "last_week"
    ? "previous week"
    : range === "week_to_date"
      ? "previous equivalent period"
      : range === "month_to_date"
        ? "previous equivalent period"
        : range === "year_to_date"
          ? "previous equivalent period"
          : range === "this_month"
            ? "previous equivalent period"
      : range === "last_month"
        ? "previous period"
        : range === "custom"
          ? "previous equivalent period"
    : range === "30"
      ? "previous 30 days"
      : range === "90"
        ? "previous 3 months"
        : range === "180"
          ? "previous 6 months"
          : range === "365"
            ? "previous 12 months"
            : "previous period";
  const comparisonHeading = `Compared with ${comparisonPeriodLabel}`;
  const comparisonEitherLabel = range === "last_week" ? "either week" : "either period";

  const comparisonInfo = (currentValue, previousValue, changeValue) => {
    const current = Number(currentValue || 0);
    const previous = Number(previousValue || 0);
    if (previous <= 0 && current <= 0) {
      return { compact: "—", primary: "—", secondary: `None in ${comparisonEitherLabel}`, detail: `None in ${comparisonEitherLabel}`, color: "var(--muted)" };
    }
    if (previous <= 0 && current > 0) {
      return { compact: "New", primary: "New", secondary: `No time in ${comparisonPeriodLabel}`, detail: `New · +${formatHM(current)}`, color: "#168A45" };
    }
    const change = Number(changeValue ?? (((current - previous) / previous) * 100));
    const delta = current - previous;
    if (Math.abs(change) < 0.05) {
      return { compact: "—", primary: "No change", secondary: `Same as ${comparisonPeriodLabel}`, detail: `No change vs ${comparisonPeriodLabel}`, color: "var(--muted)" };
    }
    const direction = change > 0 ? "↑" : "↓";
    const color = change > 0 ? "#168A45" : "#C23B3B";
    const deltaText = `${delta > 0 ? "+" : "−"}${formatHM(Math.abs(delta))}`;
    if (change >= 200) {
      const multiple = current / previous;
      return {
        compact: `${multiple.toFixed(1)}×`,
        primary: `${multiple.toFixed(1)}× ${comparisonPeriodLabel}`,
        secondary: deltaText,
        detail: `${deltaText} · ${multiple.toFixed(1)}× ${comparisonPeriodLabel}`,
        color,
      };
    }
    return {
      compact: `${direction} ${Math.abs(change).toFixed(0)}%`,
      primary: `${direction} ${Math.abs(change).toFixed(0)}%`,
      secondary: `${deltaText} vs ${comparisonPeriodLabel}`,
      detail: `${deltaText} · ${direction} ${Math.abs(change).toFixed(0)}% vs ${comparisonPeriodLabel}`,
      color,
    };
  };

  const totalMix = (data?.work_mix || []).reduce((sum, row) => sum + Number(row.seconds || 0), 0);
  const mixPalette = ["#2563D9", "#4EB68A", "#6E51C6", "#F28A49", "#8A98A8", "#3CA4D8", "#D06A8B", "#91A34E"];
  const donutBackground = useMemo(() => {
    if (!data?.work_mix?.length || totalMix <= 0) return "#edf1f5";
    let at = 0;
    const stops = data.work_mix.map((row, i) => {
      const start = at;
      at += (Number(row.seconds || 0) / totalMix) * 100;
      return `${mixPalette[i % mixPalette.length]} ${start}% ${at}%`;
    });
    return `conic-gradient(${stops.join(", ")})`;
  }, [data, totalMix]);

  function SupportChart({ rows = [] }) {
    if (!rows.length) return <div className="cb-empty">No support activity in this period.</div>;
    const width = 720, height = 210, padL = 38, padR = 10, padT = 12, padB = 34;
    const maxValue = Math.max(1, ...rows.flatMap((r) => [r.received_seconds || 0, r.helped_seconds || 0]));
    const plotH = height - padT - padB;
    const plotW = width - padL - padR;
    const groupW = plotW / Math.max(rows.length, 1);
    const barW = Math.min(18, Math.max(5, groupW * 0.28));
    const y = (v) => padT + plotH - (Number(v || 0) / maxValue) * plotH;
    return (
      <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: 230, display: "block" }} role="img" aria-label="Support received and support given over time">
        {[0, .25, .5, .75, 1].map((f) => {
          const yy = padT + plotH - plotH * f;
          return <g key={f}><line x1={padL} x2={width - padR} y1={yy} y2={yy} stroke="#E7ECF2" strokeWidth="1"/><text x={2} y={yy + 4} fontSize="10" fill="#6C7787">{formatHM(maxValue * f)}</text></g>;
        })}
        {rows.map((row, i) => {
          const cx = padL + groupW * i + groupW / 2;
          const receivedY = y(row.received_seconds);
          const givenY = y(row.helped_seconds);
          return <g key={row.week_start}>
            <rect x={cx - barW - 2} y={receivedY} width={barW} height={padT + plotH - receivedY} rx="3" fill="#2867D5"/>
            <rect x={cx + 2} y={givenY} width={barW} height={padT + plotH - givenY} rx="3" fill="#67AEEF"/>
            <text x={cx} y={height - 10} textAnchor="middle" fontSize="9.5" fill="#6C7787">{new Date(`${row.week_start}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</text>
          </g>;
        })}
      </svg>
    );
  }

  function TrendChart({ rows = [] }) {
    if (!rows.length) return <div className="cb-empty">No tracked work in this period.</div>;
    const width = 300, height = 160, padL = 34, padR = 10, padT = 14, padB = 28;
    const maxValue = Math.max(1, ...rows.map((r) => Number(r.seconds || 0)));
    const plotW = width - padL - padR, plotH = height - padT - padB;
    const x = (i) => padL + (rows.length === 1 ? plotW / 2 : (i / (rows.length - 1)) * plotW);
    const y = (v) => padT + plotH - (Number(v || 0) / maxValue) * plotH;
    const points = rows.map((r, i) => `${x(i)},${y(r.seconds)}`).join(" ");
    return (
      <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: 170, display: "block" }} role="img" aria-label="Tracked time over time">
        {[0, .5, 1].map((f) => { const yy = padT + plotH - plotH * f; return <g key={f}><line x1={padL} x2={width-padR} y1={yy} y2={yy} stroke="#E7ECF2"/><text x="1" y={yy+4} fontSize="9" fill="#718096">{formatHM(maxValue*f)}</text></g>; })}
        <polyline fill="none" stroke="#2467D7" strokeWidth="2.5" points={points}/>
        {rows.map((r, i) => <g key={r.period_start}><circle cx={x(i)} cy={y(r.seconds)} r="3.5" fill="#2467D7"/><text x={x(i)} y={height-8} textAnchor="middle" fontSize="8.5" fill="#718096">{new Date(`${r.period_start}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: range === "365" ? undefined : "numeric" })}</text></g>)}
      </svg>
    );
  }

  function CapacityTrendChart({ rows = [] }) {
    if (!rows.length) return <div className="cb-empty">No capacity trend available for this period.</div>;
    const width = 720, height = 190, padL = 42, padR = 16, padT = 22, padB = 34;
    const maxValue = Math.max(1, ...rows.flatMap((r) => [Number(r.capacity_seconds || 0), Number(r.tracked_seconds || 0), Number(r.billable_seconds || 0)]));
    const plotW = width - padL - padR, plotH = height - padT - padB;
    const x = (i) => padL + (rows.length === 1 ? plotW / 2 : (i / (rows.length - 1)) * plotW);
    const y = (v) => padT + plotH - (Number(v || 0) / maxValue) * plotH;
    const makePoints = (key) => rows.map((r, i) => `${x(i)},${y(r[key])}`).join(" ");
    return (
      <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: 205, display: "block" }} role="img" aria-label="Capacity and utilization trend">
        {[0, .25, .5, .75, 1].map((f) => { const yy = padT + plotH - plotH * f; return <g key={f}><line x1={padL} x2={width-padR} y1={yy} y2={yy} stroke="#E7ECF2"/><text x="2" y={yy+4} fontSize="9" fill="#718096">{formatHM(maxValue*f)}</text></g>; })}
        <polyline fill="none" stroke="#16A05D" strokeWidth="2" strokeDasharray="6 5" points={makePoints("capacity_seconds")}/>
        <polyline fill="none" stroke="#168A45" strokeWidth="2.5" points={makePoints("tracked_seconds")}/>
        <polyline fill="none" stroke="#2467D7" strokeWidth="2.5" points={makePoints("billable_seconds")}/>
        {rows.map((r, i) => <g key={r.period_start}>
          <circle cx={x(i)} cy={y(r.tracked_seconds)} r="3.3" fill="#168A45"/>
          <circle cx={x(i)} cy={y(r.billable_seconds)} r="3.3" fill="#2467D7"/>
          <text x={x(i)} y={height-10} textAnchor="middle" fontSize="8.8" fill="#718096">{new Date(`${r.period_start}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</text>
        </g>)}
      </svg>
    );
  }

  function LeaveTrendChart({ rows = [], granularity = "weekly" }) {
    if (!rows.length) return <div className="cb-empty">No approved leave in this period.</div>;
    const width = 720, height = 190, padL = 42, padR = 16, padT = 20, padB = 34;
    const maxValue = Math.max(1, ...rows.map((r) => Number(r.leave_seconds || 0)));
    const plotW = width - padL - padR, plotH = height - padT - padB;
    const groupW = plotW / Math.max(rows.length, 1);
    const barW = Math.min(34, Math.max(5, groupW * 0.58));
    const y = (v) => padT + plotH - (Number(v || 0) / maxValue) * plotH;
    return (
      <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: 205, display: "block" }} role="img" aria-label="Approved leave trend">
        {[0, .25, .5, .75, 1].map((f) => { const yy = padT + plotH - plotH * f; return <g key={f}><line x1={padL} x2={width-padR} y1={yy} y2={yy} stroke="#E7ECF2"/><text x="2" y={yy+4} fontSize="9" fill="#718096">{formatHM(maxValue*f)}</text></g>; })}
        {rows.map((r, i) => {
          const cx = padL + groupW * i + groupW / 2;
          const yy = y(r.leave_seconds);
          return <g key={r.period_start}>
            <rect x={cx - barW / 2} y={yy} width={barW} height={Math.max(0, padT + plotH - yy)} rx="4" fill="#4EB68A"/>
            <text x={cx} y={height-10} textAnchor="middle" fontSize="8.8" fill="#718096">{new Date(`${r.period_start}T00:00:00`).toLocaleDateString(undefined, granularity === "monthly" ? { month: "short", year: "2-digit" } : { month: "short", day: "numeric" })}</text>
          </g>;
        })}
      </svg>
    );
  }

  const cardStyle = { border: "1px solid #DDE4EC", borderRadius: 10, background: "#fff", boxShadow: "0 1px 2px rgba(16,24,40,.02)" };
  const panelStyle = { ...cardStyle, padding: 16, minWidth: 0 };

  const personCapacity = forceSelfOnly ? null : data?.capacity;
  const podSelectionMissing = isSuperAdmin && capacityView === "pod" && !capacityPodId;
  const capacityData = forceSelfOnly || podSelectionMissing ? null : ((capacityView === "team" || capacityView === "pod") && data?.team_capacity ? data.team_capacity : personCapacity);
  const capacityLabel = capacityView === "pod" ? "Pod capacity" : capacityView === "team" ? "Team capacity" : "Available capacity";
  const capacityTrackedPct = capacityData?.overall_utilization;
  const capacityBillablePct = capacityData?.client_utilization;
  const personLeaveTrends = forceSelfOnly || !calamariConnected ? null : data?.leave_trends;
  const leaveData = forceSelfOnly || !calamariConnected || podSelectionMissing ? null : ((capacityView === "team" || capacityView === "pod") && data?.team_leave_trends ? data.team_leave_trends : personLeaveTrends);
  const clientSeconds = Number(data?.summary?.billable_seconds || 0);
  const trackedSeconds = Number(data?.summary?.tracked_seconds || 0);
  const clientShare = trackedSeconds > 0 ? (clientSeconds / trackedSeconds) * 100 : 0;

  const comparisonRows = data ? [
    { label: "Tracked", current: data.summary.tracked_seconds, previous: data.summary.previous?.tracked_seconds, change: data.summary.changes?.tracked },
    { label: "Client time", current: data.summary.billable_seconds, previous: data.summary.previous?.billable_seconds, change: data.summary.changes?.billable },
    { label: "Meetings", current: data.summary.meeting_seconds, previous: data.summary.previous?.meeting_seconds, change: data.summary.changes?.meeting },
    { label: "Support received", current: data.summary.support_received_seconds, previous: data.summary.previous?.support_received_seconds, change: data.summary.changes?.support_received },
  ] : [];

  function TimeTrendChart({ rows = [] }) {
    if (!rows.length) return <div className="cb-empty">No submitted time in this period.</div>;
    const width = 720, height = 210, padL = 44, padR = 16, padT = 18, padB = 34;
    const maxValue = Math.max(1, ...rows.flatMap((r) => [Number(r.seconds || 0), Number(r.billable_seconds || 0)]));
    const plotW = width - padL - padR, plotH = height - padT - padB;
    const x = (i) => padL + (rows.length === 1 ? plotW / 2 : (i / (rows.length - 1)) * plotW);
    const y = (v) => padT + plotH - (Number(v || 0) / maxValue) * plotH;
    const points = (key) => rows.map((r, i) => `${x(i)},${y(r[key])}`).join(" ");
    return (
      <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: 220, display: "block" }} role="img" aria-label="Submitted and client time over time">
        {[0, .25, .5, .75, 1].map((f) => { const yy = padT + plotH - plotH * f; return <g key={f}><line x1={padL} x2={width-padR} y1={yy} y2={yy} stroke="#E7ECF2"/><text x="2" y={yy+4} fontSize="9" fill="#718096">{formatHM(maxValue*f)}</text></g>; })}
        <polyline fill="none" stroke="#243B53" strokeWidth="2.5" points={points("seconds")}/>
        <polyline fill="none" stroke="#2467D7" strokeWidth="2.5" points={points("billable_seconds")}/>
        {rows.map((r, i) => <g key={r.period_start}>
          <circle cx={x(i)} cy={y(r.seconds)} r="3" fill="#243B53"/>
          <circle cx={x(i)} cy={y(r.billable_seconds)} r="3" fill="#2467D7"/>
          <text x={x(i)} y={height-10} textAnchor="middle" fontSize="8.8" fill="#718096">{new Date(`${r.period_start}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: range === "365" ? undefined : "numeric" })}</text>
        </g>)}
      </svg>
    );
  }

  function DistributionList({ rows = [], total = 0, color = "#2467D7", limit = 5, empty = "No data." }) {
    const shown = rows.slice(0, limit);
    const safeTotal = Number(total || shown.reduce((sum, r) => sum + Number(r.seconds || 0), 0)) || 1;
    if (!shown.length) return <div className="cb-empty">{empty}</div>;
    return <div style={{ display: "grid", gap: 11 }}>{shown.map((row) => {
      const pct = (Number(row.seconds || 0) / safeTotal) * 100;
      return <div key={row.label}>
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: 10, alignItems: "baseline", fontSize: 11.5 }}>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{row.label}</span>
          <span style={{ whiteSpace: "nowrap", color: "var(--ink-soft)" }}><span className="cb-mono">{formatHM(row.seconds)}</span> · {Math.round(pct)}%</span>
        </div>
        <div style={{ height: 5, background: "#EDF1F5", borderRadius: 99, overflow: "hidden", marginTop: 5 }}><div style={{ height: "100%", width: `${Math.max(2, Math.min(100, pct))}%`, background: color, borderRadius: 99 }}/></div>
      </div>;
    })}</div>;
  }

  const clientWorkClients = clientWorkData?.clients || [];
  const filteredClientWorkClients = clientWorkClients.filter((client) =>
    !clientWorkSearch.trim() || client.client_name.toLowerCase().includes(clientWorkSearch.trim().toLowerCase())
  );
  const selectedClientWork = clientWorkClients.find((client) => client.client_id === clientWorkClientId) || clientWorkClients[0] || null;

  return (
    <div className="cb-insights-content">
      <div style={{ marginBottom: 18 }}>
        <div style={{ marginBottom: 12 }}>
          <div className="cb-page-title cb-serif" style={{ fontSize: 30, lineHeight: 1.05 }}>Insights</div>
          <div className="cb-page-sub" style={{ marginTop: 5 }}>Personal time and workload analysis</div>
          <div className="cb-tabs" style={{ marginTop: 14, width: "fit-content" }}>
            <button className={`cb-tab ${insightsSection === "overview" ? "active" : ""}`} onClick={() => setInsightsSection("overview")}>Overview</button>
            <button className={`cb-tab ${insightsSection === "client_work" ? "active" : ""}`} onClick={() => setInsightsSection("client_work")}>Client Work</button>
          </div>
        </div>

        <div style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 10,
          alignItems: "end",
          padding: "12px 0",
          borderTop: "1px solid #E7ECF0",
          borderBottom: "1px solid #E7ECF0"
        }}>
          {isAdmin && !forceSelfOnly && (
            <div style={{ width: 220 }}>
              <div className="cb-label">Person</div>
              <select className="cb-select" value={memberId} onChange={(e) => setMemberId(e.target.value)} style={{ width: "100%" }}>
                {selectableMembers.map((m) => <option key={m.id} value={m.id}>{m.name}{m.id === currentUser.id ? " (you)" : ""}</option>)}
              </select>
            </div>
          )}
          {insightsSection === "overview" && (
            <>
              <div style={{ width: 145 }}>
                <div className="cb-label">Period</div>
                <select className="cb-select" value={range} onChange={(e) => setRange(e.target.value)} style={{ width: "100%" }}>
                  <option value="week_to_date">Week to date</option>
                  <option value="month_to_date">Month to date</option>
                  <option value="year_to_date">Year to date</option>
                  <option value="last_week">Last week</option>
                  <option value="this_month">This month</option>
                  <option value="last_month">Last month</option>
                  <option value="30">Last 30 days</option>
                  <option value="90">Last 3 months</option>
                  <option value="180">Last 6 months</option>
                  <option value="365">Last 12 months</option>
                  <option value="custom">Custom</option>
                </select>
              </div>
              {range === "custom" && (
                <>
                  <div style={{ width: 140 }}>
                    <div className="cb-label">From</div>
                    <input type="date" className="cb-input" style={{ width: "100%" }} value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
                  </div>
                  <div style={{ width: 140 }}>
                    <div className="cb-label">To</div>
                    <input type="date" className="cb-input" style={{ width: "100%" }} value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
                  </div>
                </>
              )}
            </>
          )}
          {insightsSection === "client_work" && (
            <>
              <div style={{ width: 165 }}>
                <div className="cb-label">Work periods</div>
                <select className="cb-select" value={clientWorkView} onChange={(e) => setClientWorkView(e.target.value)} style={{ width: "100%" }}>
                  <option value="this_week">Week to date</option>
                  <option value="last_week">Last week</option>
                  <option value="this_month">Month to date</option>
                  <option value="last_month">Last month</option>
                  <option value="last_90_days">Last 90 days</option>
                  <option value="custom">Custom</option>
                  <option value="all">All periods</option>
                </select>
              </div>
              {clientWorkView === "custom" && (
                <>
                  <div style={{ width: 140 }}>
                    <div className="cb-label">From</div>
                    <input type="date" className="cb-input" style={{ width: "100%" }} value={clientWorkFrom} onChange={(e) => setClientWorkFrom(e.target.value)} />
                  </div>
                  <div style={{ width: 140 }}>
                    <div className="cb-label">To</div>
                    <input type="date" className="cb-input" style={{ width: "100%" }} value={clientWorkTo} onChange={(e) => setClientWorkTo(e.target.value)} />
                  </div>
                </>
              )}
            </>
          )}
          <div>
            <div className="cb-label" style={{ visibility: "hidden" }}>Refresh</div>
            <button className="cb-btn cb-btn-sm" onClick={insightsSection === "client_work" ? loadClientWork : refreshOverview} disabled={insightsSection === "client_work" ? clientWorkLoading : isLoading} style={{ height: 36, whiteSpace: "nowrap" }}><RotateCcw size={13} />{(insightsSection === "client_work" ? clientWorkLoading : isLoading) ? "Refreshing…" : "Refresh"}</button>
          </div>
          {isAdmin && !forceSelfOnly && (
            <div className="cb-hint" style={{ marginLeft: "auto", alignSelf: "flex-end", paddingBottom: 9, whiteSpace: "nowrap" }}>Admins can view insights for staff in their scope.</div>
          )}
          {insightsSection === "client_work" && (
            <div className="cb-hint" style={{ flexBasis: "100%", marginTop: -2, lineHeight: 1.4 }}>
              The selected range decides which work periods appear. Recorded this range counts work performed within those dates; accumulated period total includes all historical billable entries linked to the periods shown.
            </div>
          )}
        </div>
      </div>

      {insightsSection === "client_work" && (
        <>
          {clientWorkError && <div className="cb-error" style={{ marginBottom: 12 }}>{clientWorkError}</div>}
          {!clientWorkData && !clientWorkError && <TableSkeleton rows={6} />}
          {clientWorkData && (
            <>
              <div style={{ ...panelStyle, padding: 0, marginBottom: 14, overflow: "hidden" }}>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}>
                  {[
                    ["Recorded this range", formatHM(clientWorkData.range_billable_seconds || 0), clientWorkView === "all" ? "All recorded billable work" : "Billable client work recorded inside the selected dates"],
                    ["Accumulated period total", formatHM(clientWorkData.billable_seconds || 0), clientWorkView === "all" ? "All recorded billable work" : "Full historical total for the work periods shown"],
                    ["Clients", String(clientWorkData.client_count || 0), "Clients with qualifying billable work"],
                    ["Work periods", String(clientWorkData.engagement_count || 0), "Work type + recorded period"],
                  ].map(([label, value, detail], i, rows) => (
                    <div key={label} style={{ padding: "15px 18px", borderRight: i < rows.length - 1 ? "1px solid #E7ECF0" : "none" }}>
                      <div className="cb-hint" style={{ fontWeight: 650 }}>{label}</div>
                      <div className="cb-serif" style={{ fontSize: 25, fontWeight: 700, lineHeight: 1.15, marginTop: 4 }}>{value}</div>
                      <div className="cb-hint" style={{ marginTop: 5 }}>{detail}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "minmax(250px, .72fr) minmax(0, 2fr)", gap: 14, alignItems: "start", marginBottom: 18 }}>
                <div style={{ ...panelStyle, padding: 0, overflow: "hidden" }}>
                  <div style={{ padding: 12, borderBottom: "1px solid #E7ECF0" }}>
                    <input className="cb-input" value={clientWorkSearch} onChange={(e) => setClientWorkSearch(e.target.value)} placeholder="Search clients…" style={{ width: "100%" }} />
                  </div>
                  <div style={{ maxHeight: 620, overflowY: "auto" }}>
                    {filteredClientWorkClients.length === 0 && <div className="cb-empty" style={{ margin: 14 }}>No billable client work found.</div>}
                    {filteredClientWorkClients.map((client) => {
                      const active = selectedClientWork?.client_id === client.client_id;
                      return (
                        <button key={client.client_id} onClick={() => { setClientWorkClientId(client.client_id); setExpandedClientWorkKey(""); setExpandedClientWorkTaskKey(""); }} style={{ width: "100%", border: 0, borderBottom: "1px solid #EEF1F4", background: active ? "#F3F7FC" : "#fff", padding: "12px 14px", textAlign: "left", cursor: "pointer", display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: 10, alignItems: "center" }}>
                          <span style={{ minWidth: 0 }}>
                            <span style={{ display: "block", fontWeight: 700, fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{client.client_name}</span>
                            <span className="cb-hint" style={{ display: "block", marginTop: 3 }}>{client.engagement_count} work period{client.engagement_count === 1 ? "" : "s"}</span>
                          </span>
                          <span className="cb-mono" style={{ fontSize: 12.5, fontWeight: 700, whiteSpace: "nowrap" }}>{formatHM(client.seconds || 0)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div style={{ minWidth: 0 }}>
                  {!selectedClientWork ? (
                    <div style={panelStyle}><div className="cb-empty">No billable client work to show.</div></div>
                  ) : (
                    <>
                      <div style={{ ...panelStyle, marginBottom: 14 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 16, alignItems: "flex-start" }}>
                          <div>
                            <div className="cb-group-title" style={{ fontSize: 18 }}>{selectedClientWork.client_name}</div>
                            <div className="cb-hint" style={{ marginTop: 4 }}>Full submitted billable time for the work periods currently shown, including earlier entries linked to those periods.</div>
                          </div>
                          <div style={{ display: "flex", gap: 22, flexShrink: 0, textAlign: "right" }}>
                            <div>
                              <div className="cb-hint">Recorded this range</div>
                              <div className="cb-serif cb-mono" style={{ fontSize: 20, fontWeight: 750, marginTop: 2 }}>{formatHM(selectedClientWork.range_seconds || 0)}</div>
                            </div>
                            <div>
                              <div className="cb-hint">Accumulated period total</div>
                              <div className="cb-serif cb-mono" style={{ fontSize: 24, fontWeight: 750, marginTop: 2 }}>{formatHM(selectedClientWork.seconds || 0)}</div>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div style={{ ...panelStyle, padding: 0, overflow: "hidden" }}>
                        <div style={{ padding: "14px 16px", borderBottom: "1px solid #E7ECF0" }}>
                          <div className="cb-group-title" style={{ fontSize: 14 }}>Work by period</div>
                          <div className="cb-hint" style={{ marginTop: 3 }}>Grouped using the task's existing work type and Period selection. Click a row to see the tasks behind the total.</div>
                        </div>
                        {(selectedClientWork.engagements || []).length === 0 ? (
                          <div className="cb-empty" style={{ margin: 16 }}>No billable work periods found.</div>
                        ) : (
                          <div>
                            {(selectedClientWork.engagements || []).map((engagement) => {
                              const open = expandedClientWorkKey === engagement.key;
                              return (
                                <div key={engagement.key} style={{ borderBottom: "1px solid #EEF1F4" }}>
                                  <button onClick={() => { setExpandedClientWorkKey(open ? "" : engagement.key); setExpandedClientWorkTaskKey(""); }} style={{ width: "100%", border: 0, background: open ? "#FBFCFE" : "#fff", cursor: "pointer", padding: "12px 16px", textAlign: "left" }}>
                                    <div style={{ display: "grid", gridTemplateColumns: "minmax(180px,1.2fr) minmax(150px,.9fr) 100px 90px 24px", gap: 12, alignItems: "center" }}>
                                      <div style={{ fontWeight: 700, fontSize: 12.5 }}>{engagement.work_type}</div>
                                      <div style={{ fontSize: 12, color: engagement.period === "Period not recorded" ? "#8A5A00" : "var(--ink-soft)" }}>{engagement.period}</div>
                                      <div className="cb-mono" style={{ textAlign: "right", fontWeight: 700 }}>{formatHM(engagement.seconds || 0)}</div>
                                      <div className="cb-hint" style={{ textAlign: "right" }}>{engagement.task_records} task{engagement.task_records === 1 ? "" : "s"}</div>
                                      <div style={{ textAlign: "right", color: "var(--ink-soft)", fontSize: 16 }}>{open ? "⌃" : "⌄"}</div>
                                    </div>
                                    {(engagement.metrics || []).length > 0 && (
                                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                                        {engagement.metrics.map((metric) => <span key={metric.label} className="cb-chip">{metric.label}: {metric.quantity}</span>)}
                                      </div>
                                    )}
                                  </button>
                                  {open && (
                                    <div style={{ padding: "0 16px 14px", background: "#FBFCFE" }}>
                                      <div className="cb-table-wrap">
                                        <table className="cb-table">
                                          <thead><tr><th>Task</th><th className="num">Your time</th><th className="num">Completions</th><th>Worked across</th><th style={{ width: 30 }}></th></tr></thead>
                                          <tbody>
                                            {(engagement.tasks || []).map((row) => {
                                              const taskKey = `${engagement.key}||${row.task}`;
                                              const taskOpen = expandedClientWorkTaskKey === taskKey;
                                              return (
                                                <Fragment key={row.task}>
                                                  <tr onClick={() => setExpandedClientWorkTaskKey(taskOpen ? "" : taskKey)} style={{ cursor: "pointer" }}>
                                                    <td style={{ fontWeight: 650 }}>{row.task}</td>
                                                    <td className="num cb-mono">{formatHM(row.seconds || 0)}</td>
                                                    <td className="num">{row.records}</td>
                                                    <td>{engagement.first_work_date && engagement.last_work_date ? (engagement.first_work_date === engagement.last_work_date ? new Date(`${engagement.first_work_date}T00:00:00`).toLocaleDateString() : `${new Date(`${engagement.first_work_date}T00:00:00`).toLocaleDateString()} – ${new Date(`${engagement.last_work_date}T00:00:00`).toLocaleDateString()}`) : "—"}</td>
                                                    <td style={{ textAlign: "right", color: "var(--ink-soft)" }}>{taskOpen ? "⌃" : "⌄"}</td>
                                                  </tr>
                                                  {taskOpen && (
                                                    <tr>
                                                      <td colSpan={5} style={{ padding: 0, background: "#F8FAFC" }}>
                                                        <div style={{ padding: "8px 12px 10px 28px" }}>
                                                          <div className="cb-hint" style={{ marginBottom: 6 }}>Historical entries included in this task total</div>
                                                          <div style={{ display: "grid", gap: 4 }}>
                                                            {(row.entries || []).map((entry) => (
                                                              <div key={entry.task_id} style={{ display: "grid", gridTemplateColumns: "minmax(140px, 1fr) auto", gap: 12, alignItems: "center", fontSize: 11.5, padding: "5px 8px", border: "1px solid #E7ECF0", borderRadius: 6, background: "#fff" }}>
                                                                <span>{entry.work_date ? new Date(`${entry.work_date}T00:00:00`).toLocaleDateString() : "Date unavailable"}</span>
                                                                <span className="cb-mono" style={{ fontWeight: 700 }}>{formatHM(entry.seconds || 0)}</span>
                                                              </div>
                                                            ))}
                                                          </div>
                                                        </div>
                                                      </td>
                                                    </tr>
                                                  )}
                                                </Fragment>
                                              );
                                            })}
                                          </tbody>
                                        </table>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </>
          )}
        </>
      )}

      {insightsSection === "overview" && error && <div className="cb-error" style={{ marginBottom: 12 }}>{error}</div>}
      {insightsSection === "overview" && !overviewRefreshStarted && !data && !error && (
        <div style={{ ...panelStyle, padding: 22 }}>
          <div className="cb-group-title" style={{ fontSize: 14 }}>Ready when you are</div>
          <div className="cb-hint" style={{ marginTop: 5 }}>Choose the person and period, then click Refresh to load Overview. After the first refresh, changes to the Overview filters refresh automatically.</div>
        </div>
      )}
      {insightsSection === "overview" && overviewRefreshStarted && !data && !error && <TableSkeleton rows={6} />}
      {insightsSection === "overview" && data && (
        <>
          <div style={{ ...panelStyle, padding: 0, marginBottom: 14, overflow: "hidden" }}>
            <div style={{ display: "grid", gridTemplateColumns: `repeat(${personCapacity ? 4 : 3}, minmax(0, 1fr))` }}>
              {[
                ["Tracked time", formatHM(data.summary.tracked_seconds || 0), comparisonInfo(data.summary.tracked_seconds, data.summary.previous?.tracked_seconds, data.summary.changes?.tracked).detail],
                ["Client time", formatHM(clientSeconds), `${Math.round(clientShare)}% of submitted time`],
                ["Meeting time", formatHM(data.summary.meeting_seconds || 0), `${trackedSeconds > 0 ? Math.round((Number(data.summary.meeting_seconds || 0) / trackedSeconds) * 100) : 0}% of submitted time`],
                ...(personCapacity ? [["Capacity utilisation", personCapacity.overall_utilization == null ? "—" : `${Math.round(personCapacity.overall_utilization)}%`, `${formatHM(personCapacity.tracked_seconds || 0)} of ${formatHM(personCapacity.utilization_capacity_seconds ?? personCapacity.capacity_seconds ?? 0)}${data.actual_date_to && data.actual_date_to !== data.date_to ? " to date" : ""}`]] : []),
              ].map(([label, value, detail], i, rows) => <div key={label} style={{ padding: "15px 18px", borderRight: i < rows.length - 1 ? "1px solid #E7ECF0" : "none" }}>
                <div className="cb-hint" style={{ fontWeight: 650 }}>{label}</div>
                <div className="cb-serif" style={{ fontSize: 25, fontWeight: 700, lineHeight: 1.15, marginTop: 4 }}>{value}</div>
                <div className="cb-hint" style={{ marginTop: 5 }}>{detail}</div>
              </div>)}
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.75fr) minmax(320px, .8fr)", gap: 14, marginBottom: 14 }}>
            <div style={panelStyle}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 4 }}>
                <div className="cb-group-title" style={{ fontSize: 15 }}>Time trend</div>
                <div style={{ display: "flex", gap: 14, fontSize: 10.5, color: "var(--ink-soft)" }}>
                  <span><span style={{ display: "inline-block", width: 14, borderTop: "2px solid #243B53", marginRight: 5, verticalAlign: "middle" }}/>Submitted</span>
                  <span><span style={{ display: "inline-block", width: 14, borderTop: "2px solid #2467D7", marginRight: 5, verticalAlign: "middle" }}/>Client</span>
                </div>
              </div>
              <TimeTrendChart rows={data.tracked_trend || []}/>
            </div>
            <div style={panelStyle}>
              <div className="cb-group-title" style={{ fontSize: 15, marginBottom: 10 }}>{comparisonHeading}</div>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5 }}>
                <thead><tr style={{ color: "var(--muted)", textAlign: "left" }}><th style={{ padding: "0 0 7px" }}>Metric</th><th style={{ padding: "0 0 7px", textAlign: "right" }}>Current</th><th style={{ padding: "0 0 7px", textAlign: "right" }}>Previous</th><th style={{ padding: "0 0 7px", textAlign: "right" }}>Change</th></tr></thead>
                <tbody>{comparisonRows.map((row) => { const info = comparisonInfo(row.current, row.previous, row.change); return <tr key={row.label} style={{ borderTop: "1px solid #EEF1F4" }}><td style={{ padding: "9px 0" }}>{row.label}</td><td className="cb-mono" style={{ padding: "9px 0", textAlign: "right" }}>{formatHM(row.current || 0)}</td><td className="cb-mono" style={{ padding: "9px 0", textAlign: "right", color: "var(--ink-soft)" }}>{Number(row.previous || 0) > 0 ? formatHM(row.previous) : "—"}</td><td style={{ padding: "9px 0", textAlign: "right", color: info.color, fontWeight: 650 }}>{info.compact}</td></tr>; })}</tbody>
              </table>
            </div>
          </div>

          <div style={{ ...panelStyle, marginBottom: 14 }}>
            <div className="cb-group-title" style={{ fontSize: 15, marginBottom: 13 }}>Work distribution</div>
            <div style={{ display: "grid", gridTemplateColumns: "1.15fr 1fr 1fr", gap: 0 }}>
              <div style={{ paddingRight: 20 }}><div style={{ fontSize: 12, fontWeight: 700, marginBottom: 11 }}>Main categories</div><DistributionList rows={data.work_mix || []} total={data.distribution_totals?.work_mix_seconds || totalMix} color="#4B6B88" limit={6} empty="No completed work." /></div>
              <div style={{ padding: "0 20px", borderLeft: "1px solid #E8ECEF", borderRight: "1px solid #E8ECEF" }}><div style={{ fontSize: 12, fontWeight: 700, marginBottom: 11 }}>Top clients</div><DistributionList rows={data.top_clients || []} total={data.distribution_totals?.client_seconds || 0} color="#4F8FD8" empty="No client work." /></div>
              <div style={{ paddingLeft: 20 }}><div style={{ fontSize: 12, fontWeight: 700, marginBottom: 11 }}>Task types</div><DistributionList rows={data.task_type_mix || []} total={data.distribution_totals?.task_type_seconds || 0} color="#6B7C93" empty="No task-type data." /></div>
            </div>
          </div>

          {podSelectionMissing && (
            <div style={{ ...panelStyle, marginBottom: 14 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                <div>
                  <div className="cb-group-title" style={{ fontSize: 15 }}>Pod insights</div>
                  <div className="cb-hint" style={{ marginTop: 3 }}>No pod selected. Choose a pod to view its leave trends and capacity, or switch back to Person or Team.</div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                  <select className="cb-select" value={capacityPodId} onChange={(e) => setCapacityPodId(e.target.value)} style={{ minWidth: 180 }}>
                    <option value="">Select pod</option>
                    {sortedPods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                  <div className="cb-tabs">
                    <button className={`cb-tab ${capacityView === "person" ? "active" : ""}`} onClick={() => setCapacityView("person")}>Person</button>
                    <button className={`cb-tab ${capacityView === "team" ? "active" : ""}`} onClick={() => setCapacityView("team")}>Team</button>
                    <button className={`cb-tab ${capacityView === "pod" ? "active" : ""}`} onClick={() => setCapacityView("pod")}>Pod</button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {leaveData && (
            <div style={{ ...panelStyle, marginBottom: 14 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 12 }}>
                <div>
                  <div className="cb-group-title" style={{ fontSize: 15 }}>Leave trends</div>
                  <div className="cb-hint" style={{ marginTop: 3 }}>Approved leave from Calamari. Public holidays and remote-work requests are not counted here.</div>
                </div>
                {isAdmin && !forceSelfOnly && data.team_leave_trends && <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                  {isSuperAdmin && capacityView === "pod" && <select className="cb-select" value={capacityPodId} onChange={(e) => setCapacityPodId(e.target.value)} style={{ minWidth: 180 }}><option value="">Select pod</option>{sortedPods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
                  <div className="cb-tabs"><button className={`cb-tab ${capacityView === "person" ? "active" : ""}`} onClick={() => setCapacityView("person")}>Person</button><button className={`cb-tab ${capacityView === "team" ? "active" : ""}`} onClick={() => setCapacityView("team")}>Team</button>{isSuperAdmin && <button className={`cb-tab ${capacityView === "pod" ? "active" : ""}`} onClick={() => setCapacityView("pod")}>Pod</button>}</div>
                </div>}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "minmax(280px, .72fr) minmax(520px, 1.7fr)", gap: 22 }}>
                <div style={{ borderRight: "1px solid #E8ECEF", paddingRight: 22 }}>
                  {[
                    ["Approved leave", formatHM(leaveData.leave_seconds || 0), capacityView === "person" ? "Selected person" : capacityView === "pod" && leaveData.pod_name ? leaveData.pod_name : "Selected team scope"],
                    ["Equivalent workdays", Number(leaveData.equivalent_days || 0).toFixed(1).replace(/\.0$/, ""), "Based on each person's configured daily capacity"],
                    [capacityView === "person" ? "Dates affected" : "People with leave", capacityView === "person" ? String(leaveData.dates_affected || 0) : String(leaveData.people_with_leave || 0), "Approved leave in selected period"],
                    ["Peak period", leaveData.peak_period_start ? new Date(`${leaveData.peak_period_start}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: leaveData.trend_granularity === "monthly" ? undefined : "numeric", year: leaveData.trend_granularity === "monthly" ? "numeric" : undefined }) : "—", leaveData.peak_leave_seconds ? formatHM(leaveData.peak_leave_seconds) : "No approved leave"],
                  ].map(([label,value,detail], i) => <div key={label} style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 12, padding: "10px 0", borderTop: i ? "1px solid #EEF1F4" : "none" }}><div><div style={{ fontSize: 11.5 }}>{label}</div><div className="cb-hint" style={{ marginTop: 2 }}>{detail}</div></div><strong className="cb-mono" style={{ fontSize: 13 }}>{value}</strong></div>)}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 12.5 }}>{leaveData.trend_granularity === "daily" ? "Daily leave" : leaveData.trend_granularity === "monthly" ? "Monthly leave" : "Weekly leave"}</div>
                  <LeaveTrendChart rows={leaveData.trend || []} granularity={leaveData.trend_granularity}/>
                </div>
              </div>
              {(capacityView === "team" || capacityView === "pod") && (leaveData.members || []).length > 0 && (
                <div className="cb-table-wrap" style={{ marginTop: 14 }}><table className="cb-table"><thead><tr><th>Person</th><th className="num">Approved leave</th><th className="num">Equivalent days</th><th className="num">Dates affected</th></tr></thead><tbody>{leaveData.members.map((row) => <tr key={row.member_id}><td style={{ fontWeight: 650 }}>{row.name}</td><td className="num cb-mono">{formatHM(row.leave_seconds)}</td><td className="num">{Number(row.equivalent_days || 0).toFixed(1).replace(/\.0$/, "")}</td><td className="num">{row.dates_affected || 0}</td></tr>)}</tbody></table></div>
              )}
              {leaveData.leave_seconds <= 0 && <div className="cb-hint" style={{ marginTop: 8 }}>No approved leave was found for this scope and period.</div>}
            </div>
          )}

          {capacityData && (
            <div style={{ ...panelStyle, marginBottom: 14 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 12 }}>
                <div><div className="cb-group-title" style={{ fontSize: 15 }}>Capacity & utilisation</div></div>
                {isAdmin && !forceSelfOnly && data.team_capacity && <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                  {isSuperAdmin && capacityView === "pod" && <select className="cb-select" value={capacityPodId} onChange={(e) => setCapacityPodId(e.target.value)} style={{ minWidth: 180 }}><option value="">Select pod</option>{sortedPods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
                  <div className="cb-tabs"><button className={`cb-tab ${capacityView === "person" ? "active" : ""}`} onClick={() => setCapacityView("person")}>Person</button><button className={`cb-tab ${capacityView === "team" ? "active" : ""}`} onClick={() => setCapacityView("team")}>Team</button>{isSuperAdmin && <button className={`cb-tab ${capacityView === "pod" ? "active" : ""}`} onClick={() => setCapacityView("pod")}>Pod</button>}</div>
                </div>}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "minmax(300px, .75fr) minmax(520px, 1.65fr)", gap: 22 }}>
                <div style={{ borderRight: "1px solid #E8ECEF", paddingRight: 22 }}>
                  {[
                    [capacityLabel, formatHM(capacityData.capacity_seconds || 0), capacityView === "person" ? `Weekly capacity ${Number(capacityData.weekly_capacity_hours || 0).toFixed(1).replace(/\.0$/, "")}h · ${data.actual_date_to && data.actual_date_to !== data.date_to ? "full period" : "selected period"}` : capacityView === "pod" && capacityData.pod_name ? `${capacityData.pod_name} · ${data.actual_date_to && data.actual_date_to !== data.date_to ? "full period" : "selected period"}` : (data.actual_date_to && data.actual_date_to !== data.date_to ? "Full selected period" : "Selected period")],
                    ["Tracked", formatHM(capacityData.tracked_seconds || 0), capacityTrackedPct == null ? "—" : `${Math.round(capacityTrackedPct)}% utilisation${data.actual_date_to && data.actual_date_to !== data.date_to ? " to date" : ""}`],
                    ["Client", formatHM(capacityData.billable_seconds || 0), capacityBillablePct == null ? "—" : `${Math.round(capacityBillablePct)}% of capacity${data.actual_date_to && data.actual_date_to !== data.date_to ? " to date" : ""}`],
                    ["Available", formatHM(capacityData.available_seconds || 0), data.actual_date_to && data.actual_date_to !== data.date_to ? "Remaining capacity in full period" : "Remaining capacity"],
                  ].map(([label,value,detail], i) => <div key={label} style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 12, padding: "10px 0", borderTop: i ? "1px solid #EEF1F4" : "none" }}><div><div style={{ fontSize: 11.5 }}>{label}</div><div className="cb-hint" style={{ marginTop: 2 }}>{detail}</div></div><strong className="cb-mono" style={{ fontSize: 13 }}>{value}</strong></div>)}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}><div style={{ fontWeight: 700, fontSize: 12.5 }}>{capacityData.trend_granularity === "daily" ? "Daily trend" : "Weekly trend"}</div><div style={{ display: "flex", gap: 13, fontSize: 10.5, color: "var(--ink-soft)", flexWrap: "wrap" }}><span><span style={{ display: "inline-block", width: 13, borderTop: "2px dashed #16A05D", marginRight: 5, verticalAlign: "middle" }}/>Capacity</span><span><span style={{ display: "inline-block", width: 9, height: 9, borderRadius: 99, background: "#168A45", marginRight: 5 }}/>Tracked</span><span><span style={{ display: "inline-block", width: 9, height: 9, borderRadius: 99, background: "#2467D7", marginRight: 5 }}/>Client</span></div></div>
                  <CapacityTrendChart rows={capacityData.trend || []}/>
                </div>
              </div>
              {calamariConnected && capacityData?.calamari_adjustment_seconds > 0 && (
                <div className="cb-hint" style={{ marginTop: 10 }}>
                  {formatHM(capacityData.calamari_adjustment_seconds)} removed from available capacity for approved leave/public holidays from Calamari.
                </div>
              )}
              {calamariConnected && capacityData?.calamari?.warnings?.length > 0 && (
                <div className="cb-hint" style={{ marginTop: 6, color: "#8A5A00" }}>
                  Calamari sync warning: {capacityData.calamari.warnings[0]}{capacityData.calamari.warnings.length > 1 ? ` (+${capacityData.calamari.warnings.length - 1} more)` : ""}
                </div>
              )}
              {(capacityView === "team" || capacityView === "pod") && (capacityData.members || []).length > 0 && (() => {
                const showUnavailable = (capacityData.members || []).some((row) => Number(row.calamari_adjustment_seconds || 0) > 0);
                return <div className="cb-table-wrap" style={{ marginTop: 14 }}><table className="cb-table"><thead><tr><th>Person</th><th className="num">Capacity</th>{showUnavailable && <th className="num">Unavailable</th>}<th className="num">Tracked</th><th className="num">Overall</th><th className="num">Client</th><th className="num">Client util.</th><th className="num">Available</th></tr></thead><tbody>{capacityData.members.map((row) => <tr key={row.member_id}><td style={{ fontWeight: 650 }}>{row.name}</td><td className="num cb-mono">{formatHM(row.capacity_seconds)}</td>{showUnavailable && <td className="num cb-mono">{Number(row.calamari_adjustment_seconds || 0) > 0 ? formatHM(row.calamari_adjustment_seconds) : "—"}</td>}<td className="num cb-mono">{formatHM(row.tracked_seconds)}</td><td className="num">{row.overall_utilization == null ? "—" : `${Math.round(row.overall_utilization)}%`}</td><td className="num cb-mono">{formatHM(row.billable_seconds)}</td><td className="num">{row.client_utilization == null ? "—" : `${Math.round(row.client_utilization)}%`}</td><td className="num cb-mono">{formatHM(row.available_seconds)}</td></tr>)}</tbody></table></div>;
              })()}
            </div>
          )}

          <div style={{ ...panelStyle, padding: 0, marginBottom: 14, overflow: "hidden" }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}>
              <div style={{ padding: "14px 16px", borderRight: "1px solid #E8ECEF" }}><div className="cb-hint">Average task duration</div><div style={{ fontSize: 18, fontWeight: 700, marginTop: 3 }}>{formatHM(data.summary.average_task_seconds || 0)}</div></div>
              <div style={{ padding: "14px 16px", borderRight: "1px solid #E8ECEF" }}><div className="cb-hint">Completed tasks</div><div style={{ fontSize: 18, fontWeight: 700, marginTop: 3 }}>{data.summary.completed_tasks}</div></div>
              <div style={{ padding: "14px 16px", borderRight: "1px solid #E8ECEF" }}><div className="cb-hint">Days with submitted time</div><div style={{ fontSize: 18, fontWeight: 700, marginTop: 3 }}>{data.tracked_working_days || 0} of {data.working_days || 0}</div><div className="cb-hint" style={{ marginTop: 2 }}>Working days in period</div></div>
              <div style={{ padding: "14px 16px" }}><div className="cb-hint">Collaboration</div><div style={{ display: "flex", gap: 16, marginTop: 5, fontSize: 12 }}><span>Received <strong className="cb-mono">{formatHM(data.summary.support_received_seconds || 0)}</strong></span><span>Given <strong className="cb-mono">{formatHM(data.summary.support_given_seconds || 0)}</strong></span></div></div>
            </div>
          </div>

          {(data.delegation_candidates || []).length > 0 && (
            <div style={{ ...panelStyle, marginBottom: 18 }}>
              <div style={{ marginBottom: 11 }}><div className="cb-group-title" style={{ fontSize: 14 }}>Delegation evidence</div><div className="cb-hint" style={{ marginTop: 3 }}>Work you completed that has also been completed by staff.</div></div>
              <div className="cb-table-wrap"><table className="cb-table"><thead><tr><th>Client</th><th>Template</th><th>Task</th><th>Task type</th><th className="num">Your time</th><th>Previously completed by</th></tr></thead><tbody>{data.delegation_candidates.map((row) => <tr key={row.task_key}><td style={{ fontWeight: 650 }}>{row.client_name || "—"}</td><td style={{ fontWeight: 650 }}>{row.template_name || "—"}</td><td>{row.task}</td><td>{row.task_type || "—"}</td><td className="num cb-mono">{formatHM(row.seconds)}</td><td>{row.staff_names.join(", ")}</td></tr>)}</tbody></table></div>
            </div>
          )}
        </>
      )}
    </div>
  );
}


function KarbonReconciliationNoteModal({ row, memberName, onClose, onSave }) {
  const [note, setNote] = useState(row?.note || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!row) return null;
  return (
    <div className="cb-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cb-modal" style={{ maxWidth: 520 }}>
        <div className="cb-modal-head">
          <div className="cb-modal-title">Reconciliation note</div>
          <button className="cb-icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="cb-modal-body">
          <div className="cb-hint" style={{ marginBottom: 12 }}>{memberName} · {formatDate(`${row.date}T12:00:00`)}</div>
          <div className="cb-field">
            <label className="cb-label">Reason for difference</label>
            <textarea spellCheck={false} lang="en"
              className="cb-input"
              rows={5}
              autoFocus
              placeholder="Optional note for this day's reconciliation"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              style={{ resize: "vertical", minHeight: 110 }}
            />
          </div>
          {error && <div className="cb-error" style={{ marginTop: 10 }}>{error}</div>}
        </div>
        <div className="cb-modal-foot">
          <button className="cb-btn cb-btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="cb-btn cb-btn-primary" disabled={busy} onClick={async () => {
            setBusy(true); setError("");
            try { await onSave(note); }
            catch (err) { setError(err.message || "Could not save note"); setBusy(false); }
          }}>{busy ? "Saving..." : "Save note"}</button>
        </div>
      </div>
    </div>
  );
}

function KarbonReconciliationView({ members, currentUser, isAdmin, forceSelfOnly = false, showLoginToShutdown = false, pods = [] }) {
  const DEFAULT_TOLERANCE_MINUTES = 10;
  const localDate = (d) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  };
  const [viewMode, setViewMode] = useState("individual");
  const [memberId, setMemberId] = useState(currentUser?.id || "");
  const [preset, setPreset] = useState("this_week");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [data, setData] = useState(null);
  const [teamData, setTeamData] = useState(null);
  const [teamComparisonHasRun, setTeamComparisonHasRun] = useState(false);
  // null means every currently visible team member is selected. Super Admins can narrow
  // Team View to specific people without changing the underlying reconciliation logic.
  // Admin/Staff demo modes ignore this filter entirely and continue to use their normal scope.
  const [selectedTeamMemberIds, setSelectedTeamMemberIds] = useState(null);
  const [selectedTeamPodId, setSelectedTeamPodId] = useState("");
  const [teamPickerOpen, setTeamPickerOpen] = useState(false);
  const teamPickerRef = useRef(null);
  const [expandedMembers, setExpandedMembers] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [teamProgress, setTeamProgress] = useState("");
  const [error, setError] = useState("");
  const [noteRow, setNoteRow] = useState(null);
  const autoCompareTimerRef = useRef(null);
  const autoComparePendingRef = useRef(false);
  const lastTeamComparisonRangeRef = useRef("");
  const canUseTeamView = !forceSelfOnly && (isAdmin || currentUser?.role === "admin" || currentUser?.role === "super_admin");
  const effectiveMemberId = (!canUseTeamView || forceSelfOnly) ? currentUser?.id : memberId;
  const staffOptions = useMemo(() => [...(members || [])].sort((a, b) => (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" })), [members]);

  // Team View intentionally mirrors the existing admin visibility model rather than creating
  // a new permission model: Super Admin sees the workspace, while an Admin sees only the
  // non-Super-Admin people already in their assigned pod/team (or the existing unscoped admin
  // set when no pod is assigned). The backend reconciliation endpoint still enforces the same
  // scope on every member request.
  const teamOptions = useMemo(() => {
    if (!canUseTeamView) return [];
    if (currentUser?.role === "super_admin") return staffOptions;
    const canSeeSuperAdmins = hasAdditionalPermission(currentUser, ACCESS_PERMISSION.MANAGE_SUPER_ADMINS);
    const visible = staffOptions.filter((m) => (canSeeSuperAdmins || m.role !== "super_admin") && (m.role === "super_admin" || !currentUser?.pod_id || m.pod_id === currentUser.pod_id));
    const byId = new Map();
    if (currentUser?.id) byId.set(currentUser.id, currentUser);
    visible.forEach((m) => byId.set(m.id, m));
    return Array.from(byId.values()).sort((a, b) => (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" }));
  }, [staffOptions, canUseTeamView, currentUser?.id, currentUser?.role, currentUser?.pod_id, currentUser?.additional_permissions]);

  // The individual selector must use the same authorised tenant/pod scope as Team View.
  // Do not retain a selection if the member list or the user's scope changes.
  const individualOptions = useMemo(() => canUseTeamView ? teamOptions : [], [canUseTeamView, teamOptions]);
  useEffect(() => {
    if (!canUseTeamView || !currentUser?.id) return;
    if (memberId && !individualOptions.some((m) => m.id === memberId)) {
      setMemberId(currentUser.id);
      setData(null);
    }
  }, [canUseTeamView, currentUser?.id, memberId, individualOptions]);
  const canSelectTeamMembers = currentUser?.role === "super_admin" && canUseTeamView;
  const sortedTeamPods = useMemo(() => [...(pods || [])].sort((a, b) => (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" })), [pods]);
  const podScopedTeamOptions = useMemo(() => {
    const scoped = canSelectTeamMembers && selectedTeamPodId
      ? teamOptions.filter((member) => member.pod_id === selectedTeamPodId)
      : teamOptions;
    const byId = new Map();
    scoped.forEach((member) => byId.set(member.id, member));
    return Array.from(byId.values());
  }, [teamOptions, canSelectTeamMembers, selectedTeamPodId]);
  const selectedTeamOptions = useMemo(() => {
    if (!canSelectTeamMembers || selectedTeamMemberIds === null) return podScopedTeamOptions;
    return podScopedTeamOptions.filter((member) => selectedTeamMemberIds.has(member.id));
  }, [podScopedTeamOptions, canSelectTeamMembers, selectedTeamMemberIds]);
  const teamSelectionKey = useMemo(() => `${selectedTeamPodId}|${selectedTeamOptions.map((member) => member.id).join(",")}`, [selectedTeamPodId, selectedTeamOptions]);

  useEffect(() => {
    if (!teamPickerOpen) return;
    const closeOnOutside = (event) => {
      if (teamPickerRef.current && !teamPickerRef.current.contains(event.target)) setTeamPickerOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setTeamPickerOpen(false);
    };
    document.addEventListener("mousedown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [teamPickerOpen]);

  useEffect(() => {
    if (!canSelectTeamMembers || viewMode !== "team") setTeamPickerOpen(false);
  }, [canSelectTeamMembers, viewMode]);

  useEffect(() => {
    if (!selectedTeamPodId) return;
    if (!sortedTeamPods.some((pod) => pod.id === selectedTeamPodId)) {
      setSelectedTeamPodId("");
      setSelectedTeamMemberIds(null);
      setTeamData(null);
      setTeamComparisonHasRun(false);
    }
  }, [selectedTeamPodId, sortedTeamPods]);

  useEffect(() => {
    if ((!isAdmin || forceSelfOnly) && currentUser?.id) {
      setMemberId(currentUser.id);
      setViewMode("individual");
    }
  }, [isAdmin, forceSelfOnly, currentUser?.id]);

  const range = useMemo(() => {
    if (preset === "custom") return customFrom && customTo ? { from: customFrom, to: customTo } : null;
    const r = dateRangeForPreset(preset);
    if (!r) return null;
    return { from: localDate(new Date(r.fromIso)), to: localDate(new Date(r.toIso)) };
  }, [preset, customFrom, customTo]);

  async function compare() {
    if (autoCompareTimerRef.current) {
      clearTimeout(autoCompareTimerRef.current);
      autoCompareTimerRef.current = null;
    }
    autoComparePendingRef.current = false;
    if (!range) return;
    if (viewMode === "team") {
      if (!canUseTeamView || selectedTeamOptions.length === 0) return;
      lastTeamComparisonRangeRef.current = `${range.from}|${range.to}`;
      setTeamComparisonHasRun(true);
      setBusy(true); setError(""); setTeamData(null); setTeamProgress("");
      const results = [];
      try {
        // Run sequentially so Team View does not suddenly fan out a large number of Karbon
        // API calls. Each call is the exact same reconciliation request already used by the
        // individual view, preserving all existing calculations and backend permissions.
        for (let i = 0; i < selectedTeamOptions.length; i += 1) {
          const member = selectedTeamOptions[i];
          setTeamProgress(`${i + 1} of ${selectedTeamOptions.length}`);
          try {
            const reconciliation = await api.getKarbonReconciliation(member.id, range.from, range.to);
            results.push({ member, data: reconciliation, error: "" });
          } catch (err) {
            results.push({ member, data: null, error: err.message || "Could not compare with Karbon" });
          }
        }
        setTeamData(results);
      } catch (err) {
        setTeamData(null); setError(err.message || "Could not compare team with Karbon");
      } finally {
        setBusy(false); setTeamProgress("");
      }
      return;
    }

    if (!effectiveMemberId) return;
    setBusy(true); setError("");
    try { setData(await api.getKarbonReconciliation(effectiveMemberId, range.from, range.to)); }
    catch (err) { setData(null); setError(err.message || "Could not compare with Karbon"); }
    finally { setBusy(false); }
  }

  // Team View waits for the user to run the first comparison manually. After that,
  // only period changes refresh the existing comparison automatically. Team/Pod
  // selection changes deliberately require another explicit Run comparison so users
  // can finish setting the comparison scope before any Karbon requests are sent.
  useEffect(() => {
    if (!teamComparisonHasRun || viewMode !== "team" || !canUseTeamView || !range || selectedTeamOptions.length === 0) {
      autoComparePendingRef.current = false;
      if (autoCompareTimerRef.current) {
        clearTimeout(autoCompareTimerRef.current);
        autoCompareTimerRef.current = null;
      }
      return;
    }
    const rangeKey = `${range.from}|${range.to}`;
    if (rangeKey === lastTeamComparisonRangeRef.current) return;
    if (busy) {
      autoComparePendingRef.current = true;
      return;
    }
    autoComparePendingRef.current = false;
    if (autoCompareTimerRef.current) clearTimeout(autoCompareTimerRef.current);
    autoCompareTimerRef.current = setTimeout(() => {
      autoCompareTimerRef.current = null;
      compare();
    }, 350);
    return () => {
      if (autoCompareTimerRef.current) {
        clearTimeout(autoCompareTimerRef.current);
        autoCompareTimerRef.current = null;
      }
    };
  }, [teamComparisonHasRun, viewMode, isAdmin, forceSelfOnly, range?.from, range?.to]);

  // If the period changes while a comparison is already running, wait for the active
  // request to finish and refresh once with the latest period rather than overlapping
  // Karbon requests.
  useEffect(() => {
    if (busy || !autoComparePendingRef.current) return;
    if (!teamComparisonHasRun || viewMode !== "team" || !canUseTeamView || !range || selectedTeamOptions.length === 0) {
      autoComparePendingRef.current = false;
      return;
    }
    const rangeKey = `${range.from}|${range.to}`;
    if (rangeKey === lastTeamComparisonRangeRef.current) {
      autoComparePendingRef.current = false;
      return;
    }
    autoComparePendingRef.current = false;
    if (autoCompareTimerRef.current) clearTimeout(autoCompareTimerRef.current);
    autoCompareTimerRef.current = setTimeout(() => {
      autoCompareTimerRef.current = null;
      compare();
    }, 350);
    return () => {
      if (autoCompareTimerRef.current) {
        clearTimeout(autoCompareTimerRef.current);
        autoCompareTimerRef.current = null;
      }
    };
  }, [busy, teamComparisonHasRun, viewMode, isAdmin, forceSelfOnly, range?.from, range?.to]);

  const signed = (minutes) => {
    const n = Math.round(minutes || 0);
    if (n === 0) return "0m";
    return `${n > 0 ? "+" : "−"}${formatHM(Math.abs(n) * 60)}`;
  };
  const signedSeconds = (seconds) => {
    const n = Math.round(seconds || 0);
    if (n === 0) return "0m";
    return `${n > 0 ? "+" : "−"}${formatHM(Math.abs(n))}`;
  };
  const toleranceMinutes = data?.tolerance_minutes ?? DEFAULT_TOLERANCE_MINUTES;
  const isMatched = (minutes, tolerance = toleranceMinutes) => Math.abs(minutes || 0) <= tolerance;
  const status = data ? (isMatched(data.difference_minutes) ? "Matched" : "Review") : "";
  const reviewCount = data ? (data.rows || []).filter((r) => !isMatched(r.difference_minutes)).length : 0;
  const rangeLabel = range ? `${formatDate(`${range.from}T12:00:00`)} – ${formatDate(`${range.to}T12:00:00`)}` : "";

  const successfulTeamRows = (teamData || []).filter((entry) => entry.data);
  const teamClockBookMinutes = successfulTeamRows.reduce((sum, entry) => sum + (entry.data.clockbook_minutes || 0), 0);
  const teamKarbonMinutes = successfulTeamRows.reduce((sum, entry) => sum + (entry.data.karbon_minutes || 0), 0);
  const teamDifferenceMinutes = teamKarbonMinutes - teamClockBookMinutes;
  const teamLoginToShutdownSeconds = showLoginToShutdown ? successfulTeamRows.reduce((sum, entry) => {
    return sum + (entry.data.rows || []).reduce((daySum, row) => daySum + (row.net_first_login_to_shutdown_seconds || 0), 0);
  }, 0) : 0;
  const teamReviewDays = successfulTeamRows.reduce((sum, entry) => {
    const tolerance = entry.data.tolerance_minutes ?? DEFAULT_TOLERANCE_MINUTES;
    return sum + (entry.data.rows || []).filter((row) => !isMatched(row.difference_minutes, tolerance)).length;
  }, 0);

  const styles = {
    controlPanel: { background: "#fff", border: "1px solid var(--line)", borderRadius: 10, padding: "15px 16px", marginBottom: 16 },
    summaryBar: { background: "#fff", border: "1px solid var(--line)", borderRadius: 10, display: "flex", alignItems: "stretch", flexWrap: "wrap", marginBottom: 18, overflow: "hidden" },
    summaryItem: { minWidth: 170, flex: "1 1 180px", padding: "13px 16px", borderRight: "1px solid var(--line)" },
    summaryLabel: { fontSize: 10.5, fontWeight: 750, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--ink-faint)", marginBottom: 5 },
    summaryValue: { fontSize: 18, lineHeight: 1.15, fontWeight: 700, color: "var(--ink)" },
    summaryStatus: (ok) => ({ minWidth: 190, flex: "0 1 230px", padding: "13px 16px", background: ok ? "#f8fcf9" : "#fffaf0" }),
    sectionMeta: { display: "flex", alignItems: "center", gap: 8, color: "var(--ink-faint)", fontSize: 12 },
    statusPill: (ok) => ({
      display: "inline-flex", alignItems: "center", gap: 6, minWidth: 68, justifyContent: "center",
      padding: "3px 8px", borderRadius: 999, fontSize: 11.5, fontWeight: 700,
      color: ok ? "#166534" : "#92400e", background: ok ? "#f0fdf4" : "#fffbeb",
      border: `1px solid ${ok ? "#bbf7d0" : "#fde68a"}`,
    }),
    statusDot: (ok) => ({ width: 5, height: 5, borderRadius: "50%", background: ok ? "#16a34a" : "#d97706", flex: "0 0 auto" }),
    reviewRow: { background: "#fffdf5" },
    differenceGood: { color: "#166534", fontWeight: 650 },
    differenceReview: { color: "#92400e", fontWeight: 700 },
  };

  const toggleMember = (memberIdToToggle) => {
    setExpandedMembers((previous) => {
      const next = new Set(previous);
      if (next.has(memberIdToToggle)) next.delete(memberIdToToggle);
      else next.add(memberIdToToggle);
      return next;
    });
  };

  return <div>
    <div className="cb-page-head" style={{ marginBottom: 14 }}>
      <div>
        <div className="cb-page-title cb-serif">Karbon Check</div>
        <div className="cb-page-sub">Reconcile submitted ClockBook time against Karbon for the selected period.</div>
      </div>
    </div>

    {canUseTeamView && <div className="cb-tabs" style={{ width: "fit-content", marginBottom: 16 }}>
      <button type="button" className={`cb-tab ${viewMode === "individual" ? "active" : ""}`} onClick={() => { setViewMode("individual"); setError(""); }}>Individual view</button>
      <button type="button" className={`cb-tab ${viewMode === "team" ? "active" : ""}`} onClick={() => { setViewMode("team"); setError(""); setTeamComparisonHasRun(false); lastTeamComparisonRangeRef.current = ""; setTeamData(null); }}>Team view</button>
    </div>}

    <div style={styles.controlPanel}>
      <div className="cb-toolbar" style={{ display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
        {viewMode === "individual" && canUseTeamView && <div style={{ width: 240 }}><div className="cb-label">Person</div><SearchableSelect options={individualOptions} value={memberId} onChange={setMemberId} placeholder="Search staff..." getLabel={(m) => m.name} /></div>}
        {viewMode === "team" && canSelectTeamMembers && sortedTeamPods.length > 0 && <div style={{ minWidth: 190 }}>
          <div className="cb-label">Pod</div>
          <select
            className="cb-select"
            value={selectedTeamPodId}
            onChange={(e) => {
              setSelectedTeamPodId(e.target.value);
              setSelectedTeamMemberIds(null);
              setTeamData(null);
              setTeamComparisonHasRun(false);
              lastTeamComparisonRangeRef.current = "";
              setExpandedMembers(new Set());
            }}
            style={{ width: "100%", minHeight: 38 }}
          >
            <option value="">All pods</option>
            {sortedTeamPods.map((pod) => <option key={pod.id} value={pod.id}>{pod.name}</option>)}
          </select>
        </div>}
        {viewMode === "team" && <div style={{ minWidth: canSelectTeamMembers ? 280 : 220 }}>
          <div className="cb-label">Team</div>
          {canSelectTeamMembers ? (
            <div ref={teamPickerRef} style={{ position: "relative" }}>
              <button
                type="button"
                className="cb-input"
                aria-haspopup="listbox"
                aria-expanded={teamPickerOpen}
                onClick={() => setTeamPickerOpen((open) => !open)}
                style={{ width: "100%", display: "flex", alignItems: "center", minHeight: 38, cursor: "pointer", userSelect: "none", textAlign: "left" }}
              >
                <span>{selectedTeamOptions.length} of {podScopedTeamOptions.length} team member{podScopedTeamOptions.length === 1 ? "" : "s"} selected</span>
                <ChevronDown size={14} style={{ marginLeft: "auto", transform: teamPickerOpen ? "rotate(180deg)" : "none", transition: "transform 120ms ease" }} />
              </button>
              {teamPickerOpen && <div role="listbox" aria-multiselectable="true" style={{ position: "absolute", zIndex: 80, top: "calc(100% + 5px)", left: 0, minWidth: 300, maxHeight: 320, overflowY: "auto", background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 9, boxShadow: "0 10px 28px rgba(18, 28, 45, .14)", padding: 8 }}>
                <div style={{ display: "flex", gap: 6, padding: "2px 2px 8px", borderBottom: "1px solid var(--line)", marginBottom: 4 }}>
                  <button type="button" className="cb-btn cb-btn-sm" onClick={() => { setSelectedTeamMemberIds(null); setTeamData(null); setTeamComparisonHasRun(false); lastTeamComparisonRangeRef.current = ""; }}>Select all</button>
                  <button type="button" className="cb-btn cb-btn-sm cb-btn-ghost" onClick={() => { setSelectedTeamMemberIds(new Set()); setTeamData(null); setTeamComparisonHasRun(false); lastTeamComparisonRangeRef.current = ""; }}>Clear</button>
                </div>
                {podScopedTeamOptions.map((member) => {
                  const checked = selectedTeamMemberIds === null || selectedTeamMemberIds.has(member.id);
                  return <label key={member.id} style={{ display: "flex", alignItems: "center", gap: 9, padding: "7px 6px", cursor: "pointer", borderRadius: 6 }}>
                    <input type="checkbox" className="cb-checkbox" checked={checked} onChange={() => {
                      setSelectedTeamMemberIds((previous) => {
                        const next = previous === null ? new Set(podScopedTeamOptions.map((item) => item.id)) : new Set(previous);
                        if (next.has(member.id)) next.delete(member.id); else next.add(member.id);
                        return next;
                      });
                      setTeamData(null);
                      setTeamComparisonHasRun(false);
                      lastTeamComparisonRangeRef.current = "";
                    }} />
                    <span>{member.name}</span>
                  </label>;
                })}
              </div>}
            </div>
          ) : (
            <div className="cb-input" style={{ display: "flex", alignItems: "center", minHeight: 38 }}>{teamOptions.length} team member{teamOptions.length === 1 ? "" : "s"}</div>
          )}
        </div>}
        <div><div className="cb-label">Period</div><div className="cb-tabs">
          <button className={`cb-tab ${preset === "this_week" ? "active" : ""}`} onClick={() => setPreset("this_week")}>This week</button>
          <button className={`cb-tab ${preset === "last_week" ? "active" : ""}`} onClick={() => setPreset("last_week")}>Last week</button>
          <button className={`cb-tab ${preset === "custom" ? "active" : ""}`} onClick={() => setPreset("custom")}>Custom</button>
        </div></div>
        {preset === "custom" && <><div><div className="cb-label">From</div><input className="cb-input" type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} /></div><div><div className="cb-label">To</div><input className="cb-input" type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} /></div></>}
        <button className="cb-btn cb-btn-primary" onClick={compare} disabled={busy || !range || (viewMode === "individual" ? !effectiveMemberId : selectedTeamOptions.length === 0)}>
          {busy ? (viewMode === "team" && teamProgress ? `Comparing ${teamProgress}...` : "Comparing...") : (viewMode === "team" ? (teamComparisonHasRun ? "Refresh comparison" : "Run comparison") : "Compare with Karbon")}
        </button>
      </div>
    </div>

    {error && <div className="cb-error" style={{ marginBottom: 14 }}>{error}</div>}

    {viewMode === "individual" && <>
      {!data && !error && <div className="cb-empty">Select a period to run a reconciliation.</div>}
      {data && <>
        <div style={styles.summaryBar}>
          <div style={styles.summaryItem}>
            <div style={styles.summaryLabel}>ClockBook</div>
            <div className="cb-mono" style={styles.summaryValue}>{formatHM(data.clockbook_minutes * 60)}</div>
          </div>
          <div style={styles.summaryItem}>
            <div style={styles.summaryLabel}>Karbon</div>
            <div className="cb-mono" style={styles.summaryValue}>{formatHM(data.karbon_minutes * 60)}</div>
          </div>
          <div style={styles.summaryItem}>
            <div style={styles.summaryLabel}>Difference</div>
            <div className="cb-mono" style={{ ...styles.summaryValue, color: status === "Matched" ? "#166534" : "#92400e" }}>{signed(data.difference_minutes)}</div>
          </div>
          <div style={styles.summaryStatus(status === "Matched")}>
            <div style={{ display: "flex", alignItems: "center", gap: 9, justifyContent: "space-between" }}>
              <span style={styles.statusPill(status === "Matched")}><span style={styles.statusDot(status === "Matched")} />{status}</span>
              <span style={{ fontSize: 11.5, color: "var(--ink-faint)" }}>±{toleranceMinutes}m tolerance</span>
            </div>
            {reviewCount > 0 && <div style={{ fontSize: 11.5, color: "#92400e", marginTop: 6 }}>{reviewCount} day{reviewCount === 1 ? "" : "s"} to review</div>}
          </div>
        </div>

        <div className="cb-group-head" style={{ marginBottom: 10 }}>
          <div>
            <div className="cb-group-title">Daily comparison</div>
            <div style={styles.sectionMeta}><span>{data.member_name}</span><span>·</span><span>{rangeLabel}</span></div>
          </div>
        </div>

        <div className="cb-table-wrap"><table className="cb-table" style={{ tableLayout: "fixed", width: "100%" }}><colgroup>
          <col style={{ width: showLoginToShutdown ? "16%" : "30%" }} />
          <col style={{ width: showLoginToShutdown ? "9%" : "14%" }} />
          <col style={{ width: showLoginToShutdown ? "9%" : "14%" }} />
          <col style={{ width: showLoginToShutdown ? "9%" : "14%" }} />
          {showLoginToShutdown && <col style={{ width: "16%" }} />}
          {showLoginToShutdown && <col style={{ width: "10%" }} />}
          {showLoginToShutdown && <col style={{ width: "10%" }} />}
          <col style={{ width: showLoginToShutdown ? "13%" : "18%" }} />
          <col style={{ width: showLoginToShutdown ? "8%" : "10%" }} />
        </colgroup><thead><tr><th>Date</th><th className="num">ClockBook</th><th className="num">Karbon</th><th className="num">Difference</th>{showLoginToShutdown && <th className="num" style={{ whiteSpace: "normal", lineHeight: 1.2 }} title="First login-to-shutdown span less recorded inactivity time.">Net login to<br />shutdown</th>}{showLoginToShutdown && <th className="num" style={{ whiteSpace: "normal", lineHeight: 1.2 }} title="Net login-to-shutdown time minus ClockBook tracked time. Informational only; it does not affect Karbon match status.">Net span vs<br />ClockBook</th>}{showLoginToShutdown && <th className="num" style={{ whiteSpace: "normal", lineHeight: 1.2 }} title="Net login-to-shutdown time minus Karbon time. Informational only; it does not affect Karbon match status.">Net span vs<br />Karbon</th>}<th style={{ whiteSpace: "nowrap", paddingRight: 16 }}>ClockBook vs Karbon</th><th style={{ whiteSpace: "nowrap", paddingLeft: 16 }}>Note</th></tr></thead><tbody>
          {(data.rows || []).map((r) => {
            const ok = isMatched(r.difference_minutes);
            return <tr key={r.date} style={ok ? undefined : styles.reviewRow}>
              <td style={{ fontWeight: 600 }}>{formatDate(`${r.date}T12:00:00`)}</td>
              <td className="num cb-mono">{formatHM(r.clockbook_minutes * 60)}</td>
              <td className="num cb-mono">{formatHM(r.karbon_minutes * 60)}</td>
              <td className="num cb-mono" style={ok ? styles.differenceGood : styles.differenceReview}>{signed(r.difference_minutes)}</td>
              {showLoginToShutdown && <td className="num cb-mono" title={r.inactivity_seconds ? `Gross span ${formatHM(r.first_login_to_shutdown_seconds)} less ${formatHM(r.inactivity_seconds)} inactivity` : "First login-to-shutdown span less recorded inactivity time."}>{r.net_first_login_to_shutdown_seconds != null ? formatHM(r.net_first_login_to_shutdown_seconds) : "—"}</td>}
              {showLoginToShutdown && <td className="num cb-mono" title="Net login-to-shutdown time minus ClockBook tracked time. Informational only; it does not affect Karbon match status.">{r.net_first_login_to_shutdown_seconds != null ? signedSeconds(r.net_first_login_to_shutdown_seconds - ((r.clockbook_minutes || 0) * 60)) : "—"}</td>}
              {showLoginToShutdown && <td className="num cb-mono" title="Net login-to-shutdown time minus Karbon time. Informational only; it does not affect Karbon match status.">{r.net_first_login_to_shutdown_seconds != null ? signedSeconds(r.net_first_login_to_shutdown_seconds - ((r.karbon_minutes || 0) * 60)) : "—"}</td>}
              <td><span style={styles.statusPill(ok)}><span style={styles.statusDot(ok)} />{ok ? "Matched" : "Review"}</span></td>
              <td>
                <button type="button" className="cb-btn cb-btn-sm" title={r.note || "Add reconciliation note"} onClick={() => setNoteRow({ ...r, _member_id: data.member_id, _member_name: data.member_name })} style={{ minWidth: 66, justifyContent: "center" }}>
                  <StickyNote size={13} />{r.note ? "View" : "Note"}
                </button>
              </td>
            </tr>;
          })}
        </tbody></table></div>
        <div style={{ marginTop: 10, fontSize: 12, color: "var(--ink-faint)" }}>ClockBook uses final submitted duration, including manual adjustments. Differences within ±{toleranceMinutes} minutes are treated as matched.</div>
      </>}
    </>}

    {viewMode === "team" && <>
      {!teamData && !error && <div className="cb-empty">Run the comparison to see your team's Karbon reconciliation.</div>}
      {teamData && <>
        <div style={styles.summaryBar}>
          <div style={styles.summaryItem}>
            <div style={styles.summaryLabel}>Team members</div>
            <div style={styles.summaryValue}>{successfulTeamRows.length}<span style={{ fontSize: 12, fontWeight: 500, color: "var(--ink-faint)" }}> / {teamData.length}</span></div>
          </div>
          <div style={styles.summaryItem}>
            <div style={styles.summaryLabel}>ClockBook</div>
            <div className="cb-mono" style={styles.summaryValue}>{formatHM(teamClockBookMinutes * 60)}</div>
          </div>
          <div style={styles.summaryItem}>
            <div style={styles.summaryLabel}>Karbon</div>
            <div className="cb-mono" style={styles.summaryValue}>{formatHM(teamKarbonMinutes * 60)}</div>
          </div>
          <div style={styles.summaryItem}>
            <div style={styles.summaryLabel}>Difference</div>
            <div className="cb-mono" style={{ ...styles.summaryValue, color: teamReviewDays === 0 ? "#166534" : "#92400e" }}>{signed(teamDifferenceMinutes)}</div>
            <div style={{ fontSize: 11.5, color: teamReviewDays === 0 ? "var(--ink-faint)" : "#92400e", marginTop: 5 }}>{teamReviewDays === 0 ? "All compared days matched" : `${teamReviewDays} day${teamReviewDays === 1 ? "" : "s"} to review`}</div>
          </div>
          {showLoginToShutdown && <div style={styles.summaryItem}>
            <div style={styles.summaryLabel}>Net login to shutdown</div>
            <div className="cb-mono" style={styles.summaryValue}>{teamLoginToShutdownSeconds > 0 ? formatHM(teamLoginToShutdownSeconds) : "—"}</div>
            <div style={{ fontSize: 11.5, color: "var(--ink-faint)", marginTop: 5 }}>Login-to-shutdown less recorded inactivity</div>
          </div>}
        </div>

        <div className="cb-group-head" style={{ marginBottom: 10 }}>
          <div>
            <div className="cb-group-title">Team comparison</div>
            <div style={styles.sectionMeta}><span>{rangeLabel}</span><span>·</span><span>Expand a person for daily detail</span></div>
          </div>
        </div>

        <div className="cb-table-wrap"><table className="cb-table" style={{ tableLayout: "fixed", width: "100%" }}><colgroup>
          <col style={{ width: showLoginToShutdown ? "16%" : "30%" }} />
          <col style={{ width: showLoginToShutdown ? "9%" : "14%" }} />
          <col style={{ width: showLoginToShutdown ? "9%" : "14%" }} />
          <col style={{ width: showLoginToShutdown ? "9%" : "14%" }} />
          {showLoginToShutdown && <col style={{ width: "16%" }} />}
          {showLoginToShutdown && <col style={{ width: "10%" }} />}
          {showLoginToShutdown && <col style={{ width: "10%" }} />}
          <col style={{ width: showLoginToShutdown ? "13%" : "18%" }} />
          <col style={{ width: showLoginToShutdown ? "8%" : "10%" }} />
        </colgroup><thead><tr><th>Team member</th><th className="num">ClockBook</th><th className="num">Karbon</th><th className="num">Difference</th>{showLoginToShutdown && <th className="num" style={{ whiteSpace: "normal", lineHeight: 1.2 }} title="First login-to-shutdown span less recorded inactivity time.">Net login to<br />shutdown</th>}{showLoginToShutdown && <th className="num" style={{ whiteSpace: "normal", lineHeight: 1.2 }} title="Net login-to-shutdown time minus ClockBook tracked time. Informational only; it does not affect Karbon match status.">Net span vs<br />ClockBook</th>}{showLoginToShutdown && <th className="num" style={{ whiteSpace: "normal", lineHeight: 1.2 }} title="Net login-to-shutdown time minus Karbon time. Informational only; it does not affect Karbon match status.">Net span vs<br />Karbon</th>}<th>ClockBook vs Karbon</th><th></th></tr></thead><tbody>
          {teamData.map((entry) => {
            const memberData = entry.data;
            const tolerance = memberData?.tolerance_minutes ?? DEFAULT_TOLERANCE_MINUTES;
            const memberOk = memberData ? isMatched(memberData.difference_minutes, tolerance) : false;
            const memberLoginToShutdownSeconds = showLoginToShutdown && memberData
              ? (memberData.rows || []).reduce((sum, row) => sum + (row.net_first_login_to_shutdown_seconds || 0), 0)
              : 0;
            const memberClockBookSecondsForSpanDays = showLoginToShutdown && memberData
              ? (memberData.rows || []).reduce((sum, row) => row.net_first_login_to_shutdown_seconds != null ? sum + ((row.clockbook_minutes || 0) * 60) : sum, 0)
              : 0;
            const memberKarbonSecondsForSpanDays = showLoginToShutdown && memberData
              ? (memberData.rows || []).reduce((sum, row) => row.net_first_login_to_shutdown_seconds != null ? sum + ((row.karbon_minutes || 0) * 60) : sum, 0)
              : 0;
            const expanded = expandedMembers.has(entry.member.id);
            return <Fragment key={entry.member.id}>
              <tr style={memberData && !memberOk ? styles.reviewRow : undefined}>
                <td style={{ fontWeight: 700 }}>{entry.member.name}{entry.error && <div style={{ fontSize: 11.5, fontWeight: 500, color: "#92400e", marginTop: 3 }}>{entry.error}</div>}</td>
                <td className="num cb-mono">{memberData ? formatHM(memberData.clockbook_minutes * 60) : "—"}</td>
                <td className="num cb-mono">{memberData ? formatHM(memberData.karbon_minutes * 60) : "—"}</td>
                <td className="num cb-mono" style={memberData ? (memberOk ? styles.differenceGood : styles.differenceReview) : undefined}>{memberData ? signed(memberData.difference_minutes) : "—"}</td>
                {showLoginToShutdown && <td className="num cb-mono" title="Sum of daily login-to-shutdown spans less recorded inactivity.">{memberData && memberLoginToShutdownSeconds > 0 ? formatHM(memberLoginToShutdownSeconds) : "—"}</td>}
                {showLoginToShutdown && <td className="num cb-mono" title="Net login-to-shutdown time minus ClockBook tracked time for days where a net span is available. Informational only; it does not affect Karbon match status.">{memberData && memberLoginToShutdownSeconds > 0 ? signedSeconds(memberLoginToShutdownSeconds - memberClockBookSecondsForSpanDays) : "—"}</td>}
                {showLoginToShutdown && <td className="num cb-mono" title="Net login-to-shutdown time minus Karbon time for days where a net span is available. Informational only; it does not affect Karbon match status.">{memberData && memberLoginToShutdownSeconds > 0 ? signedSeconds(memberLoginToShutdownSeconds - memberKarbonSecondsForSpanDays) : "—"}</td>}
                <td>{memberData ? <span style={styles.statusPill(memberOk)}><span style={styles.statusDot(memberOk)} />{memberOk ? "Matched" : "Review"}</span> : <span className="cb-hint">Unavailable</span>}</td>
                <td className="num">{memberData && <button type="button" className="cb-icon-btn" title={expanded ? "Hide daily detail" : "Show daily detail"} onClick={() => toggleMember(entry.member.id)}>{expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}</button>}</td>
              </tr>
              {expanded && memberData && <tr><td colSpan={showLoginToShutdown ? 9 : 6} style={{ padding: 0, background: "var(--paper-soft)" }}>
                <div style={{ padding: "10px 0 14px" }}>
                  <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8, padding: "0 14px" }}>{entry.member.name} · Daily comparison</div>
                  <div className="cb-table-wrap"><table className="cb-table" style={{ tableLayout: "fixed", width: "100%" }}><colgroup>
                    <col style={{ width: showLoginToShutdown ? "16%" : "30%" }} />
                    <col style={{ width: showLoginToShutdown ? "9%" : "14%" }} />
                    <col style={{ width: showLoginToShutdown ? "9%" : "14%" }} />
                    <col style={{ width: showLoginToShutdown ? "9%" : "14%" }} />
                    {showLoginToShutdown && <col style={{ width: "16%" }} />}
                    {showLoginToShutdown && <col style={{ width: "10%" }} />}
                    {showLoginToShutdown && <col style={{ width: "10%" }} />}
                    <col style={{ width: showLoginToShutdown ? "13%" : "18%" }} />
                    <col style={{ width: showLoginToShutdown ? "8%" : "10%" }} />
                  </colgroup><thead><tr><th>Date</th><th className="num">ClockBook</th><th className="num">Karbon</th><th className="num">Difference</th>{showLoginToShutdown && <th className="num" style={{ whiteSpace: "normal", lineHeight: 1.2 }} title="First login-to-shutdown span less recorded inactivity time.">Net login to<br />shutdown</th>}{showLoginToShutdown && <th className="num" style={{ whiteSpace: "normal", lineHeight: 1.2 }} title="Net login-to-shutdown time minus ClockBook tracked time. Informational only; it does not affect Karbon match status.">Net span vs<br />ClockBook</th>}{showLoginToShutdown && <th className="num" style={{ whiteSpace: "normal", lineHeight: 1.2 }} title="Net login-to-shutdown time minus Karbon time. Informational only; it does not affect Karbon match status.">Net span vs<br />Karbon</th>}<th style={{ whiteSpace: "nowrap", paddingRight: 16 }}>ClockBook vs Karbon</th><th style={{ whiteSpace: "nowrap", paddingLeft: 16 }}>Note</th></tr></thead><tbody>
                    {(memberData.rows || []).map((row) => {
                      const rowOk = isMatched(row.difference_minutes, tolerance);
                      return <tr key={`${entry.member.id}-${row.date}`} style={rowOk ? undefined : styles.reviewRow}>
                        <td style={{ fontWeight: 600 }}>{formatDate(`${row.date}T12:00:00`)}</td>
                        <td className="num cb-mono">{formatHM(row.clockbook_minutes * 60)}</td>
                        <td className="num cb-mono">{formatHM(row.karbon_minutes * 60)}</td>
                        <td className="num cb-mono" style={rowOk ? styles.differenceGood : styles.differenceReview}>{signed(row.difference_minutes)}</td>
                        {showLoginToShutdown && <td className="num cb-mono" title={row.inactivity_seconds ? `Gross span ${formatHM(row.first_login_to_shutdown_seconds)} less ${formatHM(row.inactivity_seconds)} inactivity` : "First login-to-shutdown span less recorded inactivity time."}>{row.net_first_login_to_shutdown_seconds != null ? formatHM(row.net_first_login_to_shutdown_seconds) : "—"}</td>}
                        {showLoginToShutdown && <td className="num cb-mono" title="Net login-to-shutdown time minus ClockBook tracked time. Informational only; it does not affect Karbon match status.">{row.net_first_login_to_shutdown_seconds != null ? signedSeconds(row.net_first_login_to_shutdown_seconds - ((row.clockbook_minutes || 0) * 60)) : "—"}</td>}
                        {showLoginToShutdown && <td className="num cb-mono" title="Net login-to-shutdown time minus Karbon time. Informational only; it does not affect Karbon match status.">{row.net_first_login_to_shutdown_seconds != null ? signedSeconds(row.net_first_login_to_shutdown_seconds - ((row.karbon_minutes || 0) * 60)) : "—"}</td>}
                        <td><span style={styles.statusPill(rowOk)}><span style={styles.statusDot(rowOk)} />{rowOk ? "Matched" : "Review"}</span></td>
                        <td><button type="button" className="cb-btn cb-btn-sm" title={row.note || "Add reconciliation note"} onClick={() => setNoteRow({ ...row, _member_id: memberData.member_id, _member_name: memberData.member_name })} style={{ minWidth: 66, justifyContent: "center" }}><StickyNote size={13} />{row.note ? "View" : "Note"}</button></td>
                      </tr>;
                    })}
                  </tbody></table></div>
                </div>
              </td></tr>}
            </Fragment>;
          })}
        </tbody></table></div>
        <div style={{ marginTop: 10, fontSize: 12, color: "var(--ink-faint)" }}>Team View reuses the same individual Karbon reconciliation and the same admin/team access scope. It does not change matching, tolerance, submitted-time, or note logic.</div>
      </>}
    </>}

    {noteRow && <KarbonReconciliationNoteModal
      row={noteRow}
      memberName={noteRow._member_name || data?.member_name || ""}
      onClose={() => setNoteRow(null)}
      onSave={async (note) => {
        const targetMemberId = noteRow._member_id || effectiveMemberId;
        const saved = await api.saveKarbonReconciliationNote(targetMemberId, noteRow.date, note);
        if (viewMode === "team") {
          setTeamData((previous) => (previous || []).map((entry) => entry.member.id !== targetMemberId || !entry.data ? entry : {
            ...entry,
            data: { ...entry.data, rows: (entry.data.rows || []).map((row) => row.date === noteRow.date ? { ...row, note: saved.note || "" } : row) },
          }));
        } else {
          setData((prev) => prev ? { ...prev, rows: (prev.rows || []).map((r) => r.date === noteRow.date ? { ...r, note: saved.note || "" } : r) } : prev);
        }
        setNoteRow(null);
      }}
    />}
  </div>;
}

function SubmittedPeriodCorrectionModal({ row, onClose, onSaved }) {
  const type = row?.period_type || row?.pay_period_type || "";
  const weeklyBookkeeping = type === "weekly" && /bookkeep/i.test(`${row?.task || ""} ${row?.task_type || ""} ${row?.template_name || ""}`);
  const [year, setYear] = useState(row?.period_year != null ? String(row.period_year) : "");
  const [number, setNumber] = useState(row?.period_number != null ? String(row.period_number) : (row?.pay_period_number != null ? String(row.pay_period_number) : ""));
  const [start, setStart] = useState(row?.period_start || "");
  const [end, setEnd] = useState(row?.period_end || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (!row) return null;

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const saved = await api.updateSubmittedTaskPeriod(row.id, {
        period_year: year ? Number(year) : null,
        period_number: number ? Number(number) : null,
        period_start: start || null,
        period_end: end || null,
      });
      await onSaved(saved);
    } catch (err) {
      setError(err.message || "Could not update the period");
      setBusy(false);
    }
  };

  return (
    <div className="cb-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="cb-modal" style={{ maxWidth: 560 }}>
        <div className="cb-modal-head">
          <div>
            <div className="cb-modal-title">Correct submitted period</div>
            <div className="cb-hint" style={{ marginTop: 3 }}>{row.client} · {row.task}</div>
          </div>
          <button className="cb-icon-btn" onClick={onClose} disabled={busy}><X size={16} /></button>
        </div>
        <form onSubmit={save}>
          <div className="cb-modal-body">
            <div className="cb-hint" style={{ marginBottom: 12 }}>
              This changes only the period classification used by Export and Client Work. It does not change duration, segments, work date, task type or notes.
            </div>
            <div className="cb-field">
              <label className="cb-label">Period type</label>
              <input className="cb-input" value={PERIOD_TYPE_OPTIONS.find((o) => o.value === type)?.label || type || "Not recorded"} disabled />
            </div>
            {weeklyBookkeeping ? (
              <>
                <div className="cb-field">
                  <label className="cb-label">Bookkeeping month</label>
                  <input
                    type="month"
                    className="cb-input"
                    value={start && /^\d{4}-\d{2}/.test(start) ? start.slice(0, 7) : (year && number ? `${year}-${String(number).padStart(2, "0")}` : "")}
                    onChange={(e) => {
                      const value = e.target.value;
                      setYear(value ? value.slice(0, 4) : "");
                      setStart(value ? `${value}-01` : "");
                      setNumber("");
                    }}
                    required
                  />
                </div>
                <div className="cb-field">
                  <label className="cb-label">Week</label>
                  <select className="cb-select" value={number} onChange={(e) => setNumber(e.target.value)} required>
                    <option value="">Select week</option>
                    {[1,2,3,4,5].map((n) => <option key={n} value={n}>Week {n}</option>)}
                  </select>
                </div>
              </>
            ) : type === "daily" ? (
              <div className="cb-field">
                <label className="cb-label">Date</label>
                <input type="date" className="cb-input" value={start} onChange={(e) => setStart(e.target.value)} required />
              </div>
            ) : type === "custom" ? (
              <div className="cb-field">
                <label className="cb-label">Custom period</label>
                <div className="cb-field-row">
                  <input type="date" className="cb-input" value={start} onChange={(e) => setStart(e.target.value)} required />
                  <span style={{ color: "var(--ink-faint)", alignSelf: "center" }}>to</span>
                  <input type="date" className="cb-input" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} required />
                </div>
              </div>
            ) : (
              <div className="cb-field-row">
                <div className="cb-field" style={{ flex: 1 }}>
                  <label className="cb-label">Year</label>
                  <input type="number" min="1900" max="2100" className="cb-input" value={year} onChange={(e) => setYear(e.target.value)} required />
                </div>
                {type && type !== "year" && (
                  <div className="cb-field" style={{ flex: 1 }}>
                    <label className="cb-label">Period</label>
                    <select className="cb-select" value={number} onChange={(e) => setNumber(e.target.value)} required>
                      <option value="">Select period</option>
                      {Array.from({ length: periodNumberLimit(type) }, (_, i) => i + 1).map((n) => (
                        <option key={n} value={n}>{periodNumberLabel(type, n)}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}
            {error && <div className="cb-error" style={{ marginTop: 10 }}>{error}</div>}
          </div>
          <div className="cb-modal-foot">
            <button type="button" className="cb-btn cb-btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
            <button type="submit" className="cb-btn cb-btn-primary" disabled={busy || !type}>{busy ? "Saving…" : "Save correction"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ExportView({ members, clients, pods = [], isAdmin, currentUser, forceSelfOnly = false, onTogglePushed, onDeleteTask }) {
  const canViewTrackedTime = currentUser?.role !== "admin" || hasAdditionalPermission(currentUser, ACCESS_PERMISSION.VIEW_TRACKED_TIME);
  const [pushFilter, setPushFilter] = useState("pending");
  const [clientFilter, setClientFilter] = useState("all");
  const [exportPermittedClients, setExportPermittedClients] = useState([]);
  const [staffFilter, setStaffFilter] = useState("all");
  const [podFilter, setPodFilter] = useState("all");
  const isSuperAdminExport = currentUser?.role === "super_admin";
  const canSelectExportPod = isAdmin && !forceSelfOnly && (isSuperAdminExport || !currentUser?.pod_id);
  const permittedExportMembers = useMemo(() => members.filter((member) =>
    isSuperAdminExport || (
      (member.role !== "super_admin" || hasAdditionalPermission(currentUser, ACCESS_PERMISSION.MANAGE_SUPER_ADMINS)) &&
      (!currentUser?.pod_id || String(member.pod_id || "") === String(currentUser.pod_id))
    )
  ), [members, currentUser, isSuperAdminExport]);
  const podFilteredExportMembers = useMemo(() => podFilter === "all"
    ? permittedExportMembers
    : permittedExportMembers.filter((member) => String(member.pod_id || "") === String(podFilter)),
  [permittedExportMembers, podFilter]);
  const exportPodOptions = useMemo(() => {
    const ids = new Set(permittedExportMembers.map((member) => String(member.pod_id || "")).filter(Boolean));
    return [{ id: "all", name: "All permitted pods" }, ...pods.filter((pod) => ids.has(String(pod.id)))];
  }, [permittedExportMembers, pods]);

  const [datePreset, setDatePreset] = useState("this_week");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [copiedId, setCopiedId] = useState(null);
  const [rows, setRows] = useState([]);
  const effectiveStaffFilter = forceSelfOnly && currentUser?.id ? String(currentUser.id) : staffFilter;
  const exportVisibleStaffIds = useMemo(() => new Set(podFilteredExportMembers.map((m) => String(m.id))), [podFilteredExportMembers]);
  useEffect(() => { if (staffFilter !== "all" && !exportVisibleStaffIds.has(String(staffFilter))) setStaffFilter("all"); }, [staffFilter, exportVisibleStaffIds]);
  useEffect(() => { if (podFilter !== "all" && !exportPodOptions.some((p) => String(p.id) === String(podFilter))) setPodFilter("all"); }, [podFilter, exportPodOptions]);
  const [loadError, setLoadError] = useState("");
  const [expandedGroups, setExpandedGroups] = useState(() => new Set());
  const exportTableRef = useRef(null);
  const exportHeaderRef = useRef(null);
  const [floatingExportHeader, setFloatingExportHeader] = useState({ visible: false, left: 0, width: 0, top: 0, columns: [] });
  const [periodEditRow, setPeriodEditRow] = useState(null);

  // Export lists can become large, so keep the client/staff pickers searchable and
  // deterministic. The pseudo "all" option stays at the top; real names are A-Z.
  const exportClientOptions = useMemo(() => [
    { id: "all", name: "All clients" },
    ...[...exportPermittedClients].sort((a, b) => (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" })),
  ], [exportPermittedClients]);
  const exportStaffOptions = useMemo(() => [
    { id: "all", name: "All staff" },
    ...[...podFilteredExportMembers].sort((a, b) => (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" })),
  ], [podFilteredExportMembers]);

  useEffect(() => {
    let active = true;
    api.getExportOptions().then((result) => {
      if (active) setExportPermittedClients(result.clients || []);
    }).catch(() => { if (active) setExportPermittedClients([]); });
    return () => { active = false; };
  }, [currentUser?.id]);
  useEffect(() => {
    if (clientFilter !== "all" && !exportPermittedClients.some((c) => String(c.id) === String(clientFilter))) {
      setClientFilter("all");
    }
  }, [clientFilter, exportPermittedClients]);

  const dateRange = useMemo(() => {
    if (datePreset === "custom") return dateRangeForCustom(customFrom, customTo);
    return dateRangeForPreset(datePreset);
  }, [datePreset, customFrom, customTo]);

  const loadRows = useCallback(async () => {
    try {
      const fromIso = dateRange ? dateRange.fromIso : null;
      const toIso = dateRange ? dateRange.toIso : null;
      const data = await api.getExportRows(clientFilter, pushFilter, fromIso, toIso, effectiveStaffFilter, podFilter);
      setRows(data);
      setLoadError("");
    } catch (err) {
      setLoadError(err.message || "Could not load the export");
    }
  }, [clientFilter, pushFilter, effectiveStaffFilter, dateRange, podFilter]);

  useEffect(() => { loadRows(); }, [loadRows]);

  const totalHours = rows.reduce((sum, r) => sum + r.hours, 0);

  // Groups by Work Date + Client + Role + Task Type + User + Period. This preserves the
  // existing grouping dimensions while preventing work from different tracked dates or periods being folded together.
  // A group of exactly one task renders with no fold at all.
  const groups = useMemo(() => {
    const map = new Map();
    for (const r of rows) {
      const workDate = localWorkDateKey(r.work_started_at || r.submitted_at);
      const key = `${workDate}|||${r.client}|||${r.role || ""}|||${r.task_type || ""}|||${r.tracked_by || ""}|||${r.period_key || ""}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(r);
    }
    return Array.from(map.entries()).map(([key, groupRows]) => {
      const totalSeconds = groupRows.reduce((sum, r) => sum + r.seconds, 0);
      const allPushed = groupRows.every((r) => r.pushed);
      const anyAdjusted = groupRows.some((r) => r.adjusted);
      const dates = Array.from(new Set(groupRows.map((r) => (r.work_started_at || r.submitted_at || "").slice(0, 10))));
      const trackedBys = Array.from(new Set(groupRows.map((r) => r.tracked_by || "")));
      const bankAccounts = Array.from(new Set(groupRows.map((r) => r.bank_account || "")));
      const metrics = Array.from(new Set(groupRows.map((r) => r.metric || "")));
      const noteCount = groupRows.filter((r) => r.note).length;
      const label = (values) => (values.length === 1 ? (values[0] || "none") : "Multiple");
      return {
        key,
        workDateKey: localWorkDateKey(groupRows[0].work_started_at || groupRows[0].submitted_at),
        client: groupRows[0].client,
        role: groupRows[0].role,
        task_type: groupRows[0].task_type,
        period: groupRows[0].period || "",
        rows: groupRows,
        count: groupRows.length,
        totalSeconds,
        allPushed,
        anyAdjusted,
        noteCount,
        dateLabel: dates.length === 1 ? formatDate(groupRows[0].work_started_at || groupRows[0].submitted_at) : `${dates.length} dates`,
        trackedByLabel: label(trackedBys),
        bankAccountLabel: label(bankAccounts),
        metricLabel: label(metrics),
      };
    }).sort((a, b) => {
      const dateCmp = String(b.workDateKey || "").localeCompare(String(a.workDateKey || ""));
      if (dateCmp !== 0) return dateCmp;
      const staffCmp = String(a.trackedByLabel || "").localeCompare(String(b.trackedByLabel || ""), undefined, { sensitivity: "base" });
      if (staffCmp !== 0) return staffCmp;
      const clientCmp = String(a.client || "").localeCompare(String(b.client || ""), undefined, { sensitivity: "base" });
      if (clientCmp !== 0) return clientCmp;
      const roleCmp = String(a.role || "").localeCompare(String(b.role || ""), undefined, { sensitivity: "base" });
      if (roleCmp !== 0) return roleCmp;
      return String(a.task_type || "").localeCompare(String(b.task_type || ""), undefined, { sensitivity: "base" });
    });
  }, [rows]);

  const allStaffExportView = isAdmin && !forceSelfOnly && staffFilter === "all";

  // Keep Export within the viewport and guarantee Date + the two action buttons always
  // have enough room. The floating header and body share this exact layout. Admins who do
  // not have View tracked time get a true 15-column layout rather than an empty Tracked column.
  const exportColumnWidths = useMemo(() => {
    if (isAdmin && canViewTrackedTime) return [10, 8.5, 9.5, 7, 8, 4.5, 5.5, 5, 6.5, 5.5, 5.5, 6, 7, 4.5, 3.5, 3.5];
    if (isAdmin) return [10, 9, 10, 7.5, 8.5, 5, 6, 6.5, 6, 5.5, 7, 7.5, 4.5, 3.5, 3.5];
    return [10.5, 9.5, 11, 7, 8, 4.5, 5.5, 5, 6.5, 5.5, 5.5, 7, 7, 4.5, 3];
  }, [isAdmin, canViewTrackedTime]);

  const exportDateBlockIndexes = useMemo(() => {
    const indexes = new Map();
    let nextIndex = 0;
    for (const group of groups) {
      const key = group.workDateKey || "unknown";
      if (!indexes.has(key)) indexes.set(key, nextIndex++);
    }
    return indexes;
  }, [groups]);

  // The normal page is the scroll container, while some shared table styles create
  // intermediate overflow contexts. A fixed duplicate header is therefore more reliable
  // than CSS sticky for Export: it follows the real table bounds and uses the measured
  // column widths so labels always remain aligned with the rows.
  useLayoutEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      const table = exportTableRef.current;
      const header = exportHeaderRef.current;
      if (!table || !header) return;
      const tableRect = table.getBoundingClientRect();
      const headerRect = header.getBoundingClientRect();
      const topbar = document.querySelector(".cb-topbar");
      const topbarRect = topbar?.getBoundingClientRect?.();
      const top = Math.max(0, topbarRect && topbarRect.bottom > 0 ? topbarRect.bottom : 0);
      const visible = headerRect.top < top && tableRect.bottom > top + headerRect.height;
      const columns = Array.from(header.querySelectorAll("th")).map((cell) => cell.getBoundingClientRect().width);
      setFloatingExportHeader((prev) => {
        const next = { visible, left: tableRect.left, width: tableRect.width, top, columns };
        const sameColumns = prev.columns.length === columns.length && prev.columns.every((v, i) => Math.abs(v - columns[i]) < 0.5);
        if (prev.visible === next.visible && Math.abs(prev.left - next.left) < 0.5 && Math.abs(prev.width - next.width) < 0.5 && Math.abs(prev.top - next.top) < 0.5 && sameColumns) return prev;
        return next;
      });
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    return () => {
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [rows, groups, isAdmin, canViewTrackedTime]);

  function exportDayLabel(dateKey) {
    if (!dateKey || dateKey === "unknown") return "—";
    const [year, month, day] = dateKey.split("-").map(Number);
    const d = new Date(year, month - 1, day, 12, 0, 0);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleDateString(undefined, { weekday: "short" }).toUpperCase();
  }

  function toggleGroup(key) {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  function copyRow(r) {
    const decHours = r.hours.toFixed(2);
    const hm = formatHM(r.seconds);
    const countPart = r.change != null ? ` | ${r.metric}: ${r.start_count} to ${r.end_count} (${r.change > 0 ? "+" : ""}${r.change})` : "";
    const bankPart = r.bank_account ? ` | ${r.bank_account}` : "";
    const adjustedPart = r.adjusted && canViewTrackedTime && r.tracked_seconds != null ? ` | tracked ${formatHM(r.tracked_seconds)}, adjusted to ${hm}` : "";
    const periodPart = r.period ? ` | Period: ${r.period}` : "";
    const text = `${r.client}${bankPart}: ${exportTaskText(r)} | Role: ${r.role || "none"} | Task type: ${r.task_type || "none"}${periodPart} | ${hm} (${decHours}h)${adjustedPart}${countPart}${r.note ? ` | Note: ${r.note}` : ""}`;
    copyToClipboard(text).then((ok) => {
      if (ok) { setCopiedId(r.id); setTimeout(() => setCopiedId(null), 1600); }
    });
  }

  function copyGroup(g) {
    const totalHm = formatHM(g.totalSeconds);
    const totalDec = (g.totalSeconds / 3600).toFixed(2);
    const breakdown = g.rows.map((r) => `${exportTaskText(r)}: ${formatHM(r.seconds)}`).join(", ");
    const periodPart = g.period ? ` | Period: ${g.period}` : "";
    const text = `${g.client} | Role: ${g.role || "none"} | Task type: ${g.task_type || "none"}${periodPart} | ${totalHm} (${totalDec}h) total across ${g.count} tasks: ${breakdown}`;
    copyToClipboard(text).then((ok) => {
      if (ok) { setCopiedId(g.key); setTimeout(() => setCopiedId(null), 1600); }
    });
  }

  async function downloadCSV() {
    const fromIso = dateRange ? dateRange.fromIso : null;
    const toIso = dateRange ? dateRange.toIso : null;
    await downloadCsvFile(clientFilter, pushFilter, fromIso, toIso, `karbon-time-export-${new Date().toISOString().slice(0, 10)}.csv`, effectiveStaffFilter, podFilter);
  }
  async function copyCSV() {
    const fromIso = dateRange ? dateRange.fromIso : null;
    const toIso = dateRange ? dateRange.toIso : null;
    const text = await fetchCsvText(clientFilter, pushFilter, fromIso, toIso, effectiveStaffFilter, podFilter);
    copyToClipboard(text);
  }

  async function handleTogglePushed(id) {
    await onTogglePushed(id);
    await loadRows();
  }

  // Ticking Pushed on a folded group marks every task inside it at once, since that is
  // literally what happened, the combined total was entered as one Karbon line. Only the
  // tasks that actually need to change are touched, un-pushing a partially pushed group
  // brings everything to pushed first rather than guessing what was intended.
  async function handleToggleGroupPushed(g) {
    const target = !g.allPushed;
    for (const r of g.rows) {
      if (r.pushed !== target) {
        await onTogglePushed(r.id);
      }
    }
    await loadRows();
  }

  async function handleDelete(r) {
    if (window.confirm(`Delete this submitted entry for ${r.client}: ${r.task} (${formatHM(r.seconds)})? This cannot be undone.`)) {
      await onDeleteTask(r.id);
      await loadRows();
    }
  }

  return (
    <div style={{ position: "relative" }}>
      <div className="cb-page-head">
        <div>
          <div className="cb-page-title cb-serif">Export to Karbon</div>
          <div className="cb-page-sub">Karbon's public API cannot accept time entries yet, so bring this list into Karbon's timesheet manually. This keeps re-entry to seconds per line.</div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="cb-btn" onClick={copyCSV}><Copy size={14} />Copy CSV</button>
          <button className="cb-btn cb-btn-primary" onClick={downloadCSV}><Download size={14} />Download CSV</button>
        </div>
      </div>

      <div className="cb-filter-bar">
        <div className="cb-tabs">
          <button className={`cb-tab ${datePreset === "this_week" ? "active" : ""}`} onClick={() => setDatePreset("this_week")}>This week</button>
          <button className={`cb-tab ${datePreset === "last_week" ? "active" : ""}`} onClick={() => setDatePreset("last_week")}>Last week</button>
          <button className={`cb-tab ${datePreset === "this_month" ? "active" : ""}`} onClick={() => setDatePreset("this_month")}>This month</button>
          <button className={`cb-tab ${datePreset === "last_month" ? "active" : ""}`} onClick={() => setDatePreset("last_month")}>Last month</button>
          <button className={`cb-tab ${datePreset === "custom" ? "active" : ""}`} onClick={() => setDatePreset("custom")}>Custom</button>
        </div>
        {datePreset === "custom" ? (
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <input type="date" className="cb-input" style={{ width: 150 }} value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
            <span style={{ color: "var(--ink-faint)" }}>to</span>
            <input type="date" className="cb-input" style={{ width: 150 }} value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
          </div>
        ) : (
          dateRange && <div style={{ fontSize: 12.5, color: "var(--ink-soft)" }}>{dateRange.label}</div>
        )}
      </div>

      <div className="cb-filter-bar">
        <div className="cb-tabs">
          <button className={`cb-tab ${pushFilter === "pending" ? "active" : ""}`} onClick={() => setPushFilter("pending")}>Pending</button>
          <button className={`cb-tab ${pushFilter === "pushed" ? "active" : ""}`} onClick={() => setPushFilter("pushed")}>Pushed</button>
          <button className={`cb-tab ${pushFilter === "all" ? "active" : ""}`} onClick={() => setPushFilter("all")}>All</button>
        </div>
        <div style={{ width: 220, minWidth: 220 }}>
          <SearchableSelect
            options={exportClientOptions}
            value={clientFilter}
            onChange={setClientFilter}
            placeholder="Search clients..."
            getLabel={(c) => c.name}
          />
        </div>
        {canSelectExportPod && (
          <div style={{ width: 190, minWidth: 190 }}>
            <SearchableSelect options={exportPodOptions} value={podFilter} onChange={setPodFilter}
              placeholder="Filter by pod" getLabel={(p) => p.name} />
          </div>
        )}
        {isAdmin && !forceSelfOnly && (
          <div style={{ width: 220, minWidth: 220 }}>
            <SearchableSelect
              options={exportStaffOptions}
              value={staffFilter}
              onChange={setStaffFilter}
              placeholder="Search staff..."
              getLabel={(m) => m.name}
            />
          </div>
        )}
        <div style={{ marginLeft: "auto", fontSize: 13, color: "var(--ink-soft)" }}>
          {rows.length} entr{rows.length === 1 ? "y" : "ies"}, <span className="cb-mono" style={{ fontWeight: 600, color: "var(--ink)" }}>{totalHours.toFixed(2)}h</span> ({formatHM(totalHours * 3600)}) total
        </div>
      </div>

      {loadError && <div className="cb-error" style={{ marginBottom: 10 }}>{loadError}</div>}

      <style>{`
        .cb-export-table-wrap {
          overflow-x: clip !important;
          overflow-y: visible !important;
          width: 100%;
          max-width: 100%;
        }
        .cb-export-table-wrap .cb-table {
          width: 100% !important;
          table-layout: fixed !important;
        }
        .cb-export-table-wrap .cb-table th,
        .cb-export-table-wrap .cb-table td {
          min-width: 0 !important;
          overflow-wrap: anywhere;
          word-break: normal;
        }
        .cb-export-table-wrap .cb-table th:nth-last-child(-n+3),
        .cb-export-table-wrap .cb-table td:nth-last-child(-n+3) {
          text-align: center;
          white-space: nowrap;
          overflow-wrap: normal;
          padding-left: 5px;
          padding-right: 5px;
        }
        .cb-export-table-wrap .cb-table th:first-child,
        .cb-export-table-wrap .cb-table td:first-child {
          padding-left: 14px;
          padding-right: 8px;
        }
        .cb-export-table-wrap .cb-table th:nth-child(2),
        .cb-export-table-wrap .cb-table td:nth-child(2) {
          padding-left: 8px;
        }
        .cb-export-table-wrap .cb-table th:nth-child(9),
        .cb-export-table-wrap .cb-table th:nth-child(10),
        .cb-export-table-wrap .cb-table th:nth-child(8) {
          overflow-wrap: normal;
          word-break: normal;
          white-space: normal;
          line-height: 1.2;
        }
        .cb-export-table-wrap .cb-table td:nth-child(6) {
          overflow-wrap: normal;
          word-break: normal;
          white-space: normal;
        }
        .cb-export-table-wrap .cb-table td:nth-last-child(3) span {
          overflow-wrap: normal;
          word-break: keep-all;
          hyphens: none;
        }
        .cb-export-table-wrap .cb-icon-btn {
          width: 28px;
          min-width: 28px;
          height: 28px;
          padding: 0;
        }
      `}</style>
      {floatingExportHeader.visible && createPortal(
        <div aria-hidden="true" style={{
          position: "fixed",
          left: floatingExportHeader.left,
          top: floatingExportHeader.top,
          width: floatingExportHeader.width,
          zIndex: 250,
          pointerEvents: "none",
          overflow: "hidden",
          background: "#ffffff",
          boxShadow: "0 4px 10px rgba(24, 38, 30, 0.14)",
          borderBottom: "1px solid var(--line)",
        }}>
          <table className="cb-table" style={{ width: "100%", tableLayout: "fixed", margin: 0, background: "#ffffff" }}>
            <colgroup>{exportColumnWidths.map((width, index) => <col key={index} style={{ width: `${width}%` }} />)}</colgroup>
            <thead style={{ background: "#ffffff" }}><tr style={{ background: "#ffffff", height: 38 }}>
              <th style={{ background: "#ffffff" }}>Date</th><th style={{ background: "#ffffff" }}>Client</th><th style={{ background: "#ffffff" }}>Task</th><th style={{ background: "#ffffff" }}>Role</th><th style={{ background: "#ffffff" }}>Task type</th><th style={{ background: "#ffffff" }}>Period</th>
              <th className="num" style={{ background: "#ffffff" }}>Duration</th>{canViewTrackedTime && <th className="num" style={{ background: "#ffffff" }}>Tracked</th>}<th style={{ background: "#ffffff" }}><span style={{ display: "block" }}>Bank</span><span style={{ display: "block" }}>Account</span></th><th style={{ background: "#ffffff" }}>Metric</th><th className="num" style={{ background: "#ffffff" }}>Change</th>
              <th style={{ background: "#ffffff" }}>Note</th><th style={{ background: "#ffffff" }}>Tracked by</th><th style={{ background: "#ffffff" }}>Pushed</th><th style={{ background: "#ffffff" }}></th>{isAdmin && <th style={{ background: "#ffffff" }}></th>}
            </tr></thead>
          </table>
        </div>,
        document.body
      )}
      <div className="cb-table-wrap cb-export-table-wrap" style={{ overflowX: "clip", overflowY: "visible", maxWidth: "100%" }}>
        <table ref={exportTableRef} className="cb-table" style={{ width: "100%", tableLayout: "fixed" }}>
          <colgroup>{exportColumnWidths.map((width, index) => <col key={index} style={{ width: `${width}%` }} />)}</colgroup>
          <thead ref={exportHeaderRef}>
            <tr>
              <th>Date</th><th>Client</th><th>Task</th><th>Role</th><th>Task type</th><th>Period</th>
              <th className="num">Duration</th>{canViewTrackedTime && <th className="num">Tracked</th>}<th><span style={{ display: "block" }}>Bank</span><span style={{ display: "block" }}>Account</span></th><th>Metric</th><th className="num">Change</th>
              <th>Note</th><th>Tracked by</th><th>Pushed</th><th></th>{isAdmin && <th></th>}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={(isAdmin ? 15 : 14) + (canViewTrackedTime ? 1 : 0)}><div className="cb-empty"><ClipboardList size={18} style={{ marginBottom: 6 }} /><br />Nothing here yet. Completed tasks show up once submitted.</div></td></tr>
            )}
            {groups.map((g, groupIndex) => {
              const dateKey = g.workDateKey || "unknown";
              const dateBlockIndex = exportDateBlockIndexes.get(dateKey) ?? 0;
              const previousGroup = groupIndex > 0 ? groups[groupIndex - 1] : null;
              const previousDateKey = previousGroup ? (previousGroup.workDateKey || "unknown") : null;
              const firstOfDate = groupIndex === 0 || previousDateKey !== dateKey;
              const firstOfStaff = allStaffExportView && (firstOfDate || !previousGroup || previousGroup.trackedByLabel !== g.trackedByLabel);
              const dayLabel = exportDayLabel(dateKey);
              const blockBackground = dateBlockIndex % 2 === 0 ? "var(--paper)" : "rgba(29, 74, 56, 0.025)";
              const topLevelRowStyle = {
                background: blockBackground,
                ...(firstOfDate ? { boxShadow: "inset 0 2px 0 var(--line-strong, var(--line))" } : firstOfStaff ? { boxShadow: "inset 0 1px 0 rgba(29, 74, 56, 0.18)" } : {}),
              };
              if (g.count === 1) {
                const r = g.rows[0];
                return (
                  <tr key={r.id} style={topLevelRowStyle}>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: 7, whiteSpace: "nowrap" }}>
                        <span style={{ minWidth: 34, padding: "2px 5px", borderRadius: 5, background: "var(--green-soft, rgba(29, 74, 56, 0.09))", color: "var(--green)", fontSize: 10.5, fontWeight: 800, textAlign: "center", letterSpacing: "0.04em" }}>{dayLabel}</span>
                        <span>{formatDate(r.work_started_at || r.submitted_at)}</span>
                      </div>
                    </td>
                    <td>{r.client}</td>
                    <td><ExportTaskCell row={r} /></td>
                    <td>{r.role || "none"}</td>
                    <td>{r.task_type || "none"}</td>
                    <td>
                      {isAdmin && r.period_type ? (
                        <button
                          type="button"
                          title="Correct submitted period"
                          onClick={() => setPeriodEditRow(r)}
                          style={{ display: "block", maxWidth: "100%", padding: 0, border: 0, background: "transparent", color: "inherit", font: "inherit", textAlign: "left", cursor: "pointer", whiteSpace: "normal", overflowWrap: "normal", wordBreak: "normal" }}
                        >
                          {r.period || "none"}
                        </button>
                      ) : (
                        <span style={{ display: "block", maxWidth: "100%", whiteSpace: "normal", overflowWrap: "normal", wordBreak: "normal" }}>{r.period || "none"}</span>
                      )}
                    </td>
                    <td className="num cb-mono">{formatHM(r.seconds)}{r.adjusted && <span title="This time was edited at submission" style={{ color: "var(--amber)", marginLeft: 4 }}>*</span>}</td>
                    {canViewTrackedTime && <td className="num cb-mono">{r.adjusted && r.tracked_seconds != null ? formatHM(r.tracked_seconds) : ""}</td>}
                    <td>{r.bank_account || "none"}</td>
                    <td>{r.metric || "none"}</td>
                    <td className="num cb-mono">
                      {r.change != null ? `${r.start_count} \u2192 ${r.end_count} (${r.change > 0 ? "+" : ""}${r.change})` : "none"}
                    </td>
                    <td style={{ maxWidth: 200 }}>{r.note || "none"}</td>
                    <td>{allStaffExportView && r.tracked_by ? <span style={{ display: "inline-flex", alignItems: "center", padding: "2px 7px", borderRadius: 999, background: "var(--green-soft, rgba(29, 74, 56, 0.09))", color: "var(--green)", fontWeight: 700, whiteSpace: "normal", lineHeight: 1.15, textAlign: "center" }}>{r.tracked_by}</span> : (r.tracked_by || "none")}</td>
                    <td style={{ textAlign: "center" }}><input type="checkbox" className="cb-checkbox" checked={r.pushed} onChange={() => handleTogglePushed(r.id)} /></td>
                    <td style={{ textAlign: "center" }}>
                      <button className="cb-icon-btn" title="Copy line" onClick={() => copyRow(r)}>
                        {copiedId === r.id ? <CheckCircle2 size={14} color="var(--green)" /> : <Copy size={14} />}
                      </button>
                    </td>
                    {isAdmin && (
                      <td style={{ textAlign: "center" }}>
                        <button className="cb-icon-btn cb-btn-danger" title="Delete" onClick={() => handleDelete(r)}>
                          <Trash2 size={14} />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              }
              const expanded = expandedGroups.has(g.key);
              return (
                <Fragment key={g.key}>
                  <tr className="cb-export-group-row" style={{ cursor: "pointer", ...topLevelRowStyle }} onClick={() => toggleGroup(g.key)}>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: 7, whiteSpace: "nowrap" }}>
                        <span style={{ minWidth: 34, padding: "2px 5px", borderRadius: 5, background: "var(--green-soft, rgba(29, 74, 56, 0.09))", color: "var(--green)", fontSize: 10.5, fontWeight: 800, textAlign: "center", letterSpacing: "0.04em" }}>{dayLabel}</span>
                        <span>{g.dateLabel}</span>
                      </div>
                    </td>
                    <td>{g.client}</td>
                    <td style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <ChevronDown size={14} style={{ transform: expanded ? "rotate(180deg)" : "none", transition: "transform 0.15s", flexShrink: 0 }} />
                      {g.count} tasks
                    </td>
                    <td>{g.role || "none"}</td>
                    <td>{g.task_type || "none"}</td>
                    <td>{g.period || "none"}</td>
                    <td className="num cb-mono" style={{ fontWeight: 600 }}>
                      {formatHM(g.totalSeconds)}
                      {g.anyAdjusted && <span title="At least one of these was edited at submission" style={{ color: "var(--amber)", marginLeft: 4 }}>*</span>}
                    </td>
                    {canViewTrackedTime && <td></td>}
                    <td>{g.bankAccountLabel}</td>
                    <td>{g.metricLabel}</td>
                    <td></td>
                    <td>{g.noteCount > 0 ? `${g.noteCount} note${g.noteCount > 1 ? "s" : ""}` : "none"}</td>
                    <td>{allStaffExportView && g.trackedByLabel && g.trackedByLabel !== "none" ? <span style={{ display: "inline-flex", alignItems: "center", padding: "2px 7px", borderRadius: 999, background: "var(--green-soft, rgba(29, 74, 56, 0.09))", color: "var(--green)", fontWeight: 700, whiteSpace: "normal", lineHeight: 1.15, textAlign: "center" }}>{g.trackedByLabel}</span> : g.trackedByLabel}</td>
                    <td style={{ textAlign: "center" }} onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" className="cb-checkbox" checked={g.allPushed} onChange={() => handleToggleGroupPushed(g)} />
                    </td>
                    <td style={{ textAlign: "center" }} onClick={(e) => e.stopPropagation()}>
                      <button className="cb-icon-btn" title="Copy summary for Karbon" onClick={() => copyGroup(g)}>
                        {copiedId === g.key ? <CheckCircle2 size={14} color="var(--green)" /> : <Copy size={14} />}
                      </button>
                    </td>
                    {isAdmin && <td></td>}
                  </tr>
                  {expanded && g.rows.map((r) => (
                    <tr key={r.id} className="cb-export-group-child" style={{ background: blockBackground }}>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 7, whiteSpace: "nowrap" }}>
                          <span style={{ minWidth: 34, padding: "2px 5px", borderRadius: 5, background: "var(--green-soft, rgba(29, 74, 56, 0.09))", color: "var(--green)", fontSize: 10.5, fontWeight: 800, textAlign: "center", letterSpacing: "0.04em" }}>{dayLabel}</span>
                          <span>{formatDate(r.work_started_at || r.submitted_at)}</span>
                        </div>
                      </td>
                      <td></td>
                      <td><ExportTaskCell row={r} child /></td>
                      <td>{r.role || "none"}</td>
                      <td>{r.task_type || "none"}</td>
                      <td>
                        {isAdmin && r.period_type ? (
                          <button
                            type="button"
                            title="Correct submitted period"
                            onClick={() => setPeriodEditRow(r)}
                            style={{ display: "block", maxWidth: "100%", padding: 0, border: 0, background: "transparent", color: "inherit", font: "inherit", textAlign: "left", cursor: "pointer", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
                          >
                            {r.period || "none"}
                          </button>
                        ) : (
                          <span style={{ display: "block", maxWidth: "100%", whiteSpace: "normal", overflowWrap: "normal", wordBreak: "normal" }}>{r.period || "none"}</span>
                        )}
                      </td>
                      <td className="num cb-mono">{formatHM(r.seconds)}{r.adjusted && <span title="This time was edited at submission" style={{ color: "var(--amber)", marginLeft: 4 }}>*</span>}</td>
                      {canViewTrackedTime && <td className="num cb-mono">{r.adjusted && r.tracked_seconds != null ? formatHM(r.tracked_seconds) : ""}</td>}
                      <td>{r.bank_account || "none"}</td>
                      <td>{r.metric || "none"}</td>
                      <td className="num cb-mono">
                        {r.change != null ? `${r.start_count} \u2192 ${r.end_count} (${r.change > 0 ? "+" : ""}${r.change})` : "none"}
                      </td>
                      <td style={{ maxWidth: 200 }}>{r.note || "none"}</td>
                      <td>{allStaffExportView && r.tracked_by ? <span style={{ display: "inline-flex", alignItems: "center", padding: "2px 7px", borderRadius: 999, background: "var(--green-soft, rgba(29, 74, 56, 0.09))", color: "var(--green)", fontWeight: 700, whiteSpace: "normal", lineHeight: 1.15, textAlign: "center" }}>{r.tracked_by}</span> : (r.tracked_by || "none")}</td>
                      <td style={{ textAlign: "center" }}><input type="checkbox" className="cb-checkbox" checked={r.pushed} onChange={() => handleTogglePushed(r.id)} /></td>
                      <td>
                        <button className="cb-icon-btn" title="Copy line" onClick={() => copyRow(r)}>
                          {copiedId === r.id ? <CheckCircle2 size={14} color="var(--green)" /> : <Copy size={14} />}
                        </button>
                      </td>
                      {isAdmin && (
                        <td>
                          <button className="cb-icon-btn cb-btn-danger" title="Delete" onClick={() => handleDelete(r)}>
                            <Trash2 size={14} />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {periodEditRow && isAdmin && (
        <SubmittedPeriodCorrectionModal
          row={periodEditRow}
          onClose={() => setPeriodEditRow(null)}
          onSaved={async () => {
            setPeriodEditRow(null);
            await loadRows();
          }}
        />
      )}
    </div>
  );
}

function SetCredentialsModal({ memberName, initialEmail, isReset, onClose, onSubmit }) {
  const [email, setEmail] = useState(initialEmail || "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await onSubmit(email, password);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="cb-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cb-modal">
        <div className="cb-modal-head">
          <div className="cb-modal-title">{isReset ? "Reset password for" : "Set up login for"} {memberName}</div>
          <button className="cb-icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <form onSubmit={submit}>
          <div className="cb-modal-body">
            <div className="cb-field">
              <label className="cb-label">Email</label>
              <input className="cb-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus required />
            </div>
            <div className="cb-field">
              <label className="cb-label">{isReset ? "New password" : "Password"}</label>
              <input className="cb-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required />
            </div>
            <div className="cb-hint">Share this password with them directly.</div>
            {error && <div className="cb-error">{error}</div>}
          </div>
          <div className="cb-modal-foot">
            <button type="button" className="cb-btn cb-btn-ghost" onClick={onClose}>Cancel</button>
            <button type="submit" className="cb-btn cb-btn-primary" disabled={busy}>Save</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function roleActions(m, currentUser) {
  const isSelf = m.id === currentUser.id;
  // Super Admin actions must never be offered to regular Admins, including on their own entry.
  const canTouchSuperTier = currentUser.role === "super_admin";
  const actions = [];
  if (m.role === "member") {
    actions.push({ label: "Make admin", target: "admin" });
  }
  if (m.role === "admin") {
    actions.push({ label: "Remove admin", target: "member" });
    if (canTouchSuperTier) {
      actions.push({ label: isSelf ? "Become super admin" : "Make super admin", target: "super_admin" });
    }
  }
  if (m.role === "super_admin" && canTouchSuperTier) {
    actions.push({ label: isSelf ? "Step down to admin" : "Remove super admin", target: "admin" });
  }
  return actions;
}

function roleLabel(role) {
  if (role === "super_admin") return "Super Admin";
  if (role === "admin") return "Admin";
  return "Member";
}

function staffRoleLabel(role, viewerRole) {
  // The Super Admin tier is intentionally a management-only distinction.
  // Normal Admins, and Super Admins previewing ClockBook in Admin mode,
  // see Super Admin members labelled simply as Admin on the Staff page.
  if (role === "super_admin" && viewerRole !== "super_admin") return "Admin";
  return roleLabel(role);
}

function SlackSettingsModal({ member, onClose, onConnect, onDisconnect, onTest, onChangeChannel }) {
  const [slackEmail, setSlackEmail] = useState(member.slack_email || member.email || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [testResult, setTestResult] = useState("");

  async function handleConnect() {
    setError(""); setTestResult(""); setBusy(true);
    try {
      await onConnect(slackEmail.trim());
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleTest() {
    setError(""); setTestResult(""); setBusy(true);
    try {
      await onTest();
      setTestResult("Sent, check Slack for a message from Clockbook.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cb-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cb-modal">
        <div className="cb-modal-head">
          <div className="cb-modal-title">Notifications</div>
          <button className="cb-icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="cb-modal-body">
          {!member.slack_connected ? (
            <div className="cb-field">
              <label className="cb-label">Your Slack email</label>
              <input spellCheck={false} lang="en" className="cb-input" value={slackEmail} onChange={(e) => setSlackEmail(e.target.value)} placeholder="you@company.com" />
              <div className="cb-hint" style={{ marginTop: 6 }}>The email your Slack account uses, so Clockbook can find and message you there.</div>
            </div>
          ) : (
            <>
              <div className="cb-hint" style={{ marginBottom: 10 }}>Connected as {member.slack_email}</div>
              <div className="cb-field">
                <label className="cb-label">Where should notifications go?</label>
                <div className="cb-tabs" style={{ width: "fit-content" }}>
                  <button
                    type="button" className={`cb-tab ${member.notification_channel === "browser" ? "active" : ""}`}
                    onClick={() => onChangeChannel("browser")}
                  >
                    Browser
                  </button>
                  <button
                    type="button" className={`cb-tab ${member.notification_channel === "slack" ? "active" : ""}`}
                    onClick={() => onChangeChannel("slack")}
                  >
                    Slack
                  </button>
                </div>
              </div>
              <button className="cb-btn cb-btn-sm cb-btn-ghost" disabled={busy} onClick={handleTest}>Send a test message</button>
              {testResult && <div className="cb-hint" style={{ marginTop: 6, color: "var(--green)" }}>{testResult}</div>}
            </>
          )}
          {error && <div className="cb-error" style={{ marginTop: 10 }}>{error}</div>}
        </div>
        <div className="cb-modal-foot">
          {member.slack_connected ? (
            <button className="cb-btn cb-btn-ghost" disabled={busy} onClick={onDisconnect}>Disconnect Slack</button>
          ) : (
            <>
              <button className="cb-btn cb-btn-ghost" onClick={onClose}>Cancel</button>
              <button className="cb-btn cb-btn-primary" disabled={busy || !slackEmail.trim()} onClick={handleConnect}>Connect</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function StaffRowMenu({ items, showWhenEmpty = false }) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const buttonRef = useRef(null);
  const menuRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(e) {
      const clickedButton = buttonRef.current && buttonRef.current.contains(e.target);
      const clickedMenu = menuRef.current && menuRef.current.contains(e.target);
      if (!clickedButton && !clickedMenu) setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Runs before the browser paints, so the menu never visibly flashes at the wrong spot.
  // Portaled onto .cb-root rather than document.body, so it stays outside .cb-card-list's
  // overflow: hidden clipping, while still inheriting the color variables defined on
  // .cb-root itself, document.body sits outside that element and has none of them.
  useLayoutEffect(() => {
    if (!open || !buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    const menuHeight = menuRef.current ? menuRef.current.getBoundingClientRect().height : items.length * 36 + 8;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < menuHeight + 12 && rect.top > menuHeight;
    setPosition({
      top: openUpward ? rect.top - menuHeight - 4 : rect.bottom + 4,
      left: Math.max(8, rect.right - 175),
    });
  }, [open, items.length]);

  if (items.length === 0 && !showWhenEmpty) return null;

  return (
    <>
      <button ref={buttonRef} className="cb-icon-btn" title="More actions" onClick={() => setOpen((v) => !v)}>
        <MoreVertical size={15} />
      </button>
      {open && createPortal(
        <div ref={menuRef} className="cb-row-menu" style={{ position: "fixed", top: position.top, left: position.left }}>
          {items.length === 0 && (
            <div style={{ padding: "9px 12px", color: "var(--muted)", fontSize: 12.5 }}>
              No actions available
            </div>
          )}
          {items.map((item, i) => (
            <button
              key={i} className="cb-user-dropdown-item"
              style={item.danger ? { color: "var(--red)" } : undefined}
              onClick={() => { item.onClick(); setOpen(false); }}
            >
              {item.label}
            </button>
          ))}
        </div>,
        document.querySelector(".cb-root") || document.body
      )}
    </>
  );
}

// Retain target history across Staff route mounts, only for the authorised
// authenticated workspace. Refresh on entry, without clearing loaded labels.
function useStaffUtilisationHistory(memberId, workspaceId, permitted, active, demoAdmin, podId) {
  const token = permitted && memberId && workspaceId ? getToken() : null;
  const scope = token ? JSON.stringify([token, workspaceId, memberId, demoAdmin, podId]) : null;
  const [snapshot, setSnapshot] = useState(null);
  const revision = useRef(0);
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  useEffect(() => { setSnapshot(null); }, [scope]);
  useEffect(() => {
    if (!scope || (!active && snapshot?.scope === scope)) return;
    let live = true;
    const started = revision.current;
    const valid = () => live && scopeRef.current === scope && getToken() === token && revision.current === started;
    api.getActivityUtilisation(demoAdmin).then(rows => {
      if (valid()) setSnapshot({scope, rows, error: ''});
    }).catch(err => {
      if (valid()) setSnapshot({scope, rows: null, error: err.message || 'Unable to load utilisation targets'});
    });
    return () => { live = false; };
  }, [scope, active, token]);
  const onSaved = row => {
    if (!scope || scopeRef.current !== scope || getToken() !== token) return;
    revision.current += 1;
    setSnapshot(old => old?.scope === scope && old.rows !== null ? {
      ...old, rows: [...old.rows.filter(x => x.member_id !== row.member_id || x.effective_from !== row.effective_from), ...(row.deleted ? [] : [row])], error: ''
    } : old);
  };
  return {rows: scope && snapshot?.scope === scope ? snapshot.rows : null,
    error: scope && snapshot?.scope === scope ? snapshot.error : '', onSaved};
}

function StaffView({ members, currentUser, isAdmin, isDemoAdminMode = false, onAddMember, onManualAddMember, invitationRefreshKey = 0, onChangeRole, onChangeCapacity, onChangeTimezone, onChangeWorkArrangement, onSetCredentials, onDeleteMember, onConnectCalendar, onDisconnectCalendar, pods, onAssignPod, onConnectSlack, onDisconnectSlack, onTestSlack, onChangeNotificationChannel, staffUtilisationHistory }) {
  const [settingUpId, setSettingUpId] = useState(null);
  const [error, setError] = useState("");
  const [showSlackSettings, setShowSlackSettings] = useState(false);
  const [birthdayMemberId, setBirthdayMemberId] = useState(null);
  const [invitations, setInvitations] = useState([]);
  const [invitationMessage, setInvitationMessage] = useState("");
  const maySetUtilisation = isAdmin && hasAdditionalPermission(currentUser, ACCESS_PERMISSION.MANAGE_UTILISATION);
  const utilisationRows = maySetUtilisation ? staffUtilisationHistory.rows : null;
  const onUtilisationSaved = staffUtilisationHistory.onSaved;
  const crossPodAssignments = hasAdditionalPermission(currentUser, ACCESS_PERMISSION.ASSIGN_PODS_ACROSS_PODS);
  const canChangeOwnPod = currentUser?.role === "super_admin" || hasAdditionalPermission(currentUser, ACCESS_PERMISSION.CHANGE_OWN_POD);
  const mayAssignPod = currentUser?.role === "super_admin" || hasAdditionalPermission(currentUser, ACCESS_PERMISSION.MANAGE_PODS) || crossPodAssignments;
  // Staff directory visibility follows the existing tenant-scoped member list and
  // the current Admin pod scope. Never broaden Super Admin or unassigned Admin access.
  const staffDirectoryMembers = useMemo(() => {
    const scoped = currentUser?.role === "admin"
      ? members.filter((m) => m.role === "super_admin" ? (!isDemoAdminMode && !currentUser.pod_id && hasAdditionalPermission(currentUser, ACCESS_PERMISSION.MANAGE_SUPER_ADMINS)) : (crossPodAssignments || !currentUser.pod_id || m.pod_id === currentUser.pod_id))
      : members;
    // In Super Admin's simulated Admin view only, show a self entry for
    // personal preferences and ordinary staff settings without exposing other Super Admins.
    if (!isDemoAdminMode || !currentUser) return scoped;
    // The real Super Admin is excluded from the simulated Admin's ordinary
    // staff scope; add back only the current user's restricted demo self entry.
    const safeScoped = scoped.filter((m) => m.role !== "super_admin");
    return [{ ...currentUser, __demo_self_entry: true }, ...safeScoped.filter((m) => m.id !== currentUser.id)];
  }, [members, currentUser, isDemoAdminMode, crossPodAssignments]);
  const settingUpMember = staffDirectoryMembers.find((m) => m.id === settingUpId);
  useEffect(() => {
    if (settingUpId && !staffDirectoryMembers.some((m) => m.id === settingUpId)) setSettingUpId(null);
    if (birthdayMemberId && !staffDirectoryMembers.some((m) => m.id === birthdayMemberId)) setBirthdayMemberId(null);
  }, [staffDirectoryMembers, settingUpId, birthdayMemberId]);

  const loadInvitations = useCallback(async () => {
    if (!isAdmin) { setInvitations([]); return; }
    try {
      const rows = await api.getTenantInvitations();
      setInvitations(rows.filter((row) => row.status === "pending"));
    } catch (err) {
      setError(err.message || "Could not load invitations");
    }
  }, [isAdmin]);

  useEffect(() => { loadInvitations(); }, [loadInvitations, invitationRefreshKey]);

  function invitationUrl(token) {
    return `${window.location.origin}${window.location.pathname}?invite=${encodeURIComponent(token)}`;
  }

  async function regenerateInvitation(invitation) {
    try {
      const updated = await api.regenerateTenantInvitation(invitation.id);
      if (updated.email_status === "sent") {
        setInvitationMessage(`Invitation email resent to ${updated.email}.`);
      } else {
        const url = invitationUrl(updated.token);
        const copied = await copyToClipboard(url);
        if (!copied) window.prompt("Copy invitation link", url);
        setInvitationMessage(copied
          ? `Email could not be sent. A new invitation link was copied for ${updated.email}.`
          : `Email could not be sent. A new invitation link was created for ${updated.email}.`);
      }
      await loadInvitations();
    } catch (err) {
      setError(err.message || "Could not resend invitation");
    }
  }

  async function revokeInvitation(invitation) {
    if (!window.confirm(`Revoke the invitation for ${invitation.email}?`)) return;
    try {
      await api.revokeTenantInvitation(invitation.id);
      setInvitationMessage(`Invitation revoked for ${invitation.email}.`);
      await loadInvitations();
    } catch (err) {
      setError(err.message || "Could not revoke invitation");
    }
  }
  const timezoneOptions = useMemo(() => {
    let zones = [];
    try { zones = Intl.supportedValuesOf ? Intl.supportedValuesOf("timeZone") : []; } catch (_) {}
    if (!zones.length) zones = ["Asia/Colombo", "Europe/Dublin", "Europe/London", "America/New_York", "America/Toronto", "America/Vancouver", "Australia/Sydney", "Asia/Dubai"];
    return zones.map((z) => ({ id: z, name: z.replace(/_/g, " ") }));
  }, []);

  async function handleDelete(m) {
    if (!window.confirm(`Delete ${m.name}? This cannot be undone.`)) return;
    try {
      await onDeleteMember(m.id);
    } catch (err) {
      setError(err.message);
      setTimeout(() => setError(""), 5000);
    }
  }

  return (
    <div style={{ position: "relative" }}>
      <div className="cb-page-head">
        <div>
          <div className="cb-page-title cb-serif">Staff</div>
          <div className="cb-page-sub">Everyone with access to this workspace, and who has admin rights.</div>
        </div>
        {isAdmin && (
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            {(currentUser?.role === "super_admin" || hasAdditionalPermission(currentUser, ACCESS_PERMISSION.ADD_STAFF_MANUALLY)) && (
              <button className="cb-btn cb-btn-ghost" onClick={onManualAddMember}><Plus size={15} />Add staff manually</button>
            )}
            <button className="cb-btn cb-btn-primary" onClick={onAddMember}><Plus size={15} />Invite teammate</button>
          </div>
        )}
      </div>
      {error && <div className="cb-error" style={{ marginBottom: 10 }}>{error}</div>}
      {maySetUtilisation && staffUtilisationHistory.error && <div className="cb-error" style={{ marginBottom: 10 }}>{staffUtilisationHistory.error}</div>}
      {invitationMessage && <div className="cb-notice" style={{ marginBottom: 10 }}>{invitationMessage}</div>}
      {isAdmin && invitations.length > 0 && (
        <div className="cb-card" style={{ marginBottom: 14 }}>
          <div className="cb-card-head">
            <div>
              <div className="cb-tmpl-field">Pending invitations</div>
              <div className="cb-tmpl-name">Waiting to join this workspace</div>
            </div>
          </div>
          <div style={{ padding: "4px 14px" }}>
            {invitations.map((invitation) => (
              <div key={invitation.id} className="cb-row" style={{ paddingLeft: 0, paddingRight: 0 }}>
                <div className="cb-row-main">
                  <div className="cb-row-task">{invitation.name}</div>
                  <div className="cb-row-meta">{invitation.email} · {staffRoleLabel(invitation.role, currentUser?.role)} · expires {formatDate(invitation.expires_at)}</div>
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <button className="cb-btn cb-btn-sm cb-btn-ghost" onClick={() => regenerateInvitation(invitation)}>Resend email</button>
                  <button className="cb-btn cb-btn-sm cb-btn-ghost" onClick={() => revokeInvitation(invitation)}>Revoke</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="cb-card-list">
        {staffDirectoryMembers.map((m) => {
          const protectedSuperAdmin = currentUser?.role === "admin" && m.role === "super_admin";
          const podAssignmentOnly = m.profile_limited || protectedSuperAdmin || (currentUser?.role === "admin" && !!currentUser.pod_id && m.pod_id !== currentUser.pod_id && m.id !== currentUser.id);
          // Cross-pod assignment visibility does not confer permission to edit staff settings.
          return <div className="cb-row" key={m.id}>
            <div className="cb-row-main" style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <Avatar member={m} size={28} />
              <div>
                <div className="cb-row-task">{m.name}{m.id === currentUser.id ? " (you)" : ""}</div>
                <div className="cb-row-meta">
                  {m.id === currentUser.id
                    ? (currentUser.role === "member" ? "Staff" : staffRoleLabel(currentUser.role, currentUser.role))
                    : staffRoleLabel(m.role, currentUser.role)}
                  {!m.email && " \u00b7 No login set up yet"}
                  {m.google_calendar_connected && " \u00b7 Calendar connected"}
                  {m.pod_id && ` \u00b7 ${(pods.find((p) => p.id === m.pod_id) || {}).name || "Unknown pod"}`}
                </div>
              </div>
            </div>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              {isAdmin && !m.profile_limited && (
                <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11.5, color: "var(--muted)", whiteSpace: "nowrap" }}>
                  <label style={{ display: "flex", alignItems: "center", gap: 5 }}>
                    Capacity
                    <input
                      className="cb-input"
                      type="number" min="0" max="168" step="0.5"
                      defaultValue={Number(m.weekly_capacity_hours ?? 40)}
                      disabled={podAssignmentOnly}
                      onBlur={(e) => {
                        const value = Number(e.target.value);
                        if (Number.isFinite(value) && value >= 0 && value <= 168 && value !== Number(m.weekly_capacity_hours ?? 40)) onChangeCapacity(m.id, value, m.capacity_effective_from);
                      }}
                      style={{ width: 70, padding: "6px 8px", fontSize: 12.5 }}
                      aria-label={`Weekly capacity hours for ${m.name}`}
                    />
                    h/wk
                  </label>
                  {maySetUtilisation && (currentUser.role === "super_admin" || (isDemoAdminMode && (m.role !== "super_admin" || (m.__demo_self_entry === true && m.id === currentUser.id))) || (currentUser.role === "admin" && (currentUser.pod_id ? (m.role === "member" && m.id !== currentUser.id && m.pod_id === currentUser.pod_id) : (m.role !== "super_admin" || hasAdditionalPermission(currentUser, ACCESS_PERMISSION.MANAGE_SUPER_ADMINS))))) && <UtilisationField member={m} history={utilisationRows === null ? null : utilisationRows.filter(r => r.member_id === m.id)} onSaved={onUtilisationSaved} /> }
                  <label style={{ display: "flex", alignItems: "center", gap: 5 }}>
                    From
                    <input
                      className="cb-input"
                      type="date"
                      defaultValue={m.capacity_effective_from || ""}
                      disabled={podAssignmentOnly}
                      onBlur={(e) => {
                        const value = e.target.value;
                        const currentValue = m.capacity_effective_from || "";
                        if (value !== currentValue) onChangeCapacity(m.id, Number(m.weekly_capacity_hours ?? 40), value || null);
                      }}
                      style={{ width: 138, padding: "6px 8px", fontSize: 12.5 }}
                      aria-label={`Capacity effective from for ${m.name}`}
                    />
                  </label>
                </div>
              )}
              {isAdmin && !m.profile_limited && (
                <select
                  className="cb-select"
                  style={{ width: 118, minWidth: 118, padding: "6px 24px 6px 10px", fontSize: 12.5 }}
                  value={m.work_arrangement || "office"}
                  disabled={podAssignmentOnly}
                  onChange={(e) => onChangeWorkArrangement(m.id, e.target.value)}
                  aria-label={`Work arrangement for ${m.name}`}
                  title="Work arrangement"
                >
                  <option value="office">Office</option>
                  <option value="remote">Remote</option>
                </select>
              )}
              {isAdmin && !m.profile_limited && (
                <div style={{ width: 180, minWidth: 180 }}>
                  {podAssignmentOnly ? (
                    <input className="cb-input" type="text" disabled readOnly
                      value={m.timezone_name || "Not set"}
                      aria-label={`Time zone for ${m.name} (read only)`}
                      style={{ width: "100%", fontSize: 12.5, padding: "7px 10px" }} />
                  ) : (
                  <SearchableSelect
                    options={timezoneOptions}
                    value={m.timezone_name || ""}
                    onChange={(value) => value !== (m.timezone_name || "") && onChangeTimezone(m.id, value)}
                    placeholder="Select time zone..."
                    getLabel={(z) => z.name}
                    viewportAware
                    allowClear
                    clearLabel="Not set"
                  />
                  )}
                </div>
              )}
              {(!protectedSuperAdmin && (m.id === currentUser.id ? canChangeOwnPod : mayAssignPod) && pods.length > 0) && (
                <select
                  className="cb-select"
                  style={{ width: 150, padding: "6px 24px 6px 10px", fontSize: 12.5 }}
                  value={m.pod_id || ""}
                  onChange={(e) => onAssignPod(m.id, e.target.value || null)}
                >
                  {(m.id === currentUser.id ? canChangeOwnPod : (currentUser.role !== "admin" || !currentUser.pod_id || crossPodAssignments)) && <option value="">No pod</option>}
                  {pods.filter((p) => m.id === currentUser.id ? canChangeOwnPod : (currentUser.role !== "admin" || !currentUser.pod_id || crossPodAssignments || p.id === currentUser.pod_id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              )}
              {m.__demo_self_entry && !canChangeOwnPod && (
                <div
                  className="cb-select"
                  title="Pod assignment cannot be changed in Admin Demo Mode"
                  style={{ width: 150, padding: "7px 10px", fontSize: 12.5, color: "var(--ink-soft)", background: "var(--paper-soft)", cursor: "default" }}
                >
                  {(pods.find((p) => p.id === m.pod_id) || {}).name || "No pod"}
                </div>
              )}
              {currentUser.role === "admin" && !(m.id === currentUser.id ? canChangeOwnPod : mayAssignPod) && !m.__demo_self_entry && (
                <div
                  className="cb-select"
                  title="Pod assignments require authorised Admin access"
                  style={{ width: 150, padding: "7px 10px", fontSize: 12.5, color: "var(--ink-soft)", background: "var(--paper-soft)", cursor: "default" }}
                >
                  {(pods.find((p) => p.id === m.pod_id) || {}).name || "No pod"}
                </div>
              )}
              <StaffRowMenu
                showWhenEmpty={podAssignmentOnly}
                items={[
                  ...(m.id === currentUser.id ? [
                    {
                      label: m.google_calendar_connected ? "Disconnect calendar" : "Connect Google Calendar",
                      onClick: m.google_calendar_connected ? onDisconnectCalendar : onConnectCalendar,
                    },
                    { label: "Notifications", onClick: () => setShowSlackSettings(true) },
                    { label: "My birthday", onClick: () => setBirthdayMemberId(m.id) },
                  ] : []),
                  ...(isAdmin && !podAssignmentOnly && !m.__demo_self_entry ? [
                    ...(m.id !== currentUser.id ? [{ label: "Birthday preferences", onClick: () => setBirthdayMemberId(m.id) }] : []),
                    { label: m.email ? "Reset password" : "Set up login", onClick: () => setSettingUpId(m.id) },
                    ...roleActions(m, currentUser).map((action) => ({
                      label: action.label, onClick: () => onChangeRole(m.id, action.target),
                    })),
                    ...(m.id !== currentUser.id ? [{ label: "Delete", danger: true, onClick: () => handleDelete(m) }] : []),
                  ] : []),
                ]}
              />
            </div>
          </div>;
        })}
      </div>
      {birthdayMemberId && <BirthdayPreferences key={birthdayMemberId} member={staffDirectoryMembers.find(m => m.id === birthdayMemberId)} onClose={() => setBirthdayMemberId(null)} />}
      {settingUpMember && (
        <SetCredentialsModal
          memberName={settingUpMember.name}
          initialEmail={settingUpMember.email}
          isReset={!!settingUpMember.email}
          onClose={() => setSettingUpId(null)}
          onSubmit={async (email, password) => {
            await onSetCredentials(settingUpMember.id, email, password);
            setSettingUpId(null);
          }}
        />
      )}
      {showSlackSettings && (
        <SlackSettingsModal
          member={members.find((m) => m.id === currentUser.id) || currentUser}
          onClose={() => setShowSlackSettings(false)}
          onConnect={onConnectSlack}
          onDisconnect={onDisconnectSlack}
          onTest={onTestSlack}
          onChangeChannel={onChangeNotificationChannel}
        />
      )}
    </div>
  );
}

function niceDuration(ms) {
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function AlertsBanner({ onEnable, onDismiss }) {
  return (
    <div className="cb-notice">
      <span>Turn on alerts so Clockbook can reach you even if you are on a different tab or app when a timer gets paused.</span>
      <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
        <button className="cb-btn cb-btn-sm cb-btn-primary" onClick={onEnable}>Enable alerts</button>
        <button className="cb-btn cb-btn-sm cb-btn-ghost" onClick={onDismiss}>Not now</button>
      </div>
    </div>
  );
}

function localDateKeyFromDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function HelpReportView() {
  const [details, setDetails] = useState(null);
  const [detailsError, setDetailsError] = useState(false);
  const [sortBy, setSortBy] = useState("received_seconds");
  const [periodMode, setPeriodMode] = useState("today");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [expandedPair, setExpandedPair] = useState(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [personFilter, setPersonFilter] = useState("all");

  function loadReports(showRefreshing = false) {
    if (showRefreshing) setIsRefreshing(true);
    setDetailsError(false);
    api.getHelpEventsDetail()
      .then(setDetails)
      .catch(() => setDetailsError(true))
      .finally(() => { if (showRefreshing) setIsRefreshing(false); });
  }

  useEffect(() => { loadReports(); }, []);

  async function deleteEntry(entry) {
    if (!entry.task_id) return;
    if (!window.confirm(`Remove this entry? "${entry.member_name}" ${entry.direction === "helped" ? "helped" : "received help from"} "${entry.colleague_name}" for ${formatHM(entry.seconds)}.`)) return;
    try {
      await api.deleteTask(entry.task_id);
      loadReports();
    } catch (err) {
      alert("Could not remove this entry, it may be outside the window this can be deleted in.");
    }
  }


  function startOfLocalWeek(d) {
    const out = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const day = out.getDay();
    out.setDate(out.getDate() + (day === 0 ? -6 : 1 - day));
    out.setHours(0, 0, 0, 0);
    return out;
  }

  const activeRange = useMemo(() => {
    const now = new Date();
    let start = null;
    let end = null;
    if (periodMode === "today") {
      start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    } else if (periodMode === "this_week") {
      start = startOfLocalWeek(now);
      end = new Date(start); end.setDate(end.getDate() + 6); end.setHours(23, 59, 59, 999);
    } else if (periodMode === "last_week") {
      start = startOfLocalWeek(now); start.setDate(start.getDate() - 7);
      end = new Date(start); end.setDate(end.getDate() + 6); end.setHours(23, 59, 59, 999);
    } else if (periodMode === "this_month") {
      start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    } else if (periodMode === "last_month") {
      start = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
      end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
    } else if (periodMode === "custom" && customFrom && customTo) {
      start = new Date(`${customFrom}T00:00:00`);
      end = new Date(`${customTo}T23:59:59.999`);
    }
    return { start, end };
  }, [periodMode, customFrom, customTo]);

  const periodDetails = useMemo(() => {
    if (!details) return [];
    if (!activeRange.start || !activeRange.end) return details;
    return details.filter((d) => {
      const t = new Date(d.created_at).getTime();
      return Number.isFinite(t) && t >= activeRange.start.getTime() && t <= activeRange.end.getTime();
    });
  }, [details, activeRange]);

  const helpPeople = useMemo(() => Array.from(new Set((periodDetails || []).map((d) => d.member_name).filter(Boolean))).sort((a, b) => a.localeCompare(b)), [periodDetails]);

  const filteredDetails = useMemo(() => {
    if (personFilter === "all") return periodDetails;
    return periodDetails.filter((d) => d.member_name === personFilter);
  }, [periodDetails, personFilter]);

  const summaryRows = useMemo(() => {
    const byPerson = {};
    for (const d of filteredDetails) {
      if (!byPerson[d.member_name]) byPerson[d.member_name] = { member_name: d.member_name, helped_seconds: 0, received_seconds: 0, helped_count: 0, received_count: 0 };
      const row = byPerson[d.member_name];
      if (d.direction === "helped") {
        row.helped_seconds += d.seconds;
        row.helped_count += 1;
      } else {
        row.received_seconds += d.seconds;
        row.received_count += 1;
      }
    }
    return Object.values(byPerson).map((row) => {
      const totalCount = row.helped_count + row.received_count;
      const totalSeconds = row.helped_seconds + row.received_seconds;
      return {
        ...row,
        net_support_seconds: row.helped_seconds - row.received_seconds,
        average_entry_seconds: totalCount ? totalSeconds / totalCount : 0,
      };
    }).sort((a, b) => b[sortBy] - a[sortBy]);
  }, [filteredDetails, sortBy]);

  const helpSummary = useMemo(() => {
    const helpedSeconds = summaryRows.reduce((sum, row) => sum + Number(row.helped_seconds || 0), 0);
    const receivedSeconds = summaryRows.reduce((sum, row) => sum + Number(row.received_seconds || 0), 0);
    const entryCount = summaryRows.reduce((sum, row) => sum + Number(row.helped_count || 0) + Number(row.received_count || 0), 0);
    const topHelper = [...summaryRows].sort((a, b) => b.helped_seconds - a.helped_seconds)[0] || null;
    const mostSupported = [...summaryRows].sort((a, b) => b.received_seconds - a.received_seconds)[0] || null;
    return {
      helpedSeconds,
      receivedSeconds,
      netSeconds: helpedSeconds - receivedSeconds,
      averageEntrySeconds: entryCount ? (helpedSeconds + receivedSeconds) / entryCount : 0,
      topHelper,
      mostSupported,
    };
  }, [summaryRows]);

  const reconciliationRows = useMemo(() => {
    const pairs = {};
    function ensure(receiver, helper) {
      const key = `${receiver}|||${helper}`;
      if (!pairs[key]) pairs[key] = { key, receiver, helper, receiverSeconds: 0, receiverCount: 0, helperSeconds: 0, helperCount: 0, entries: [] };
      return pairs[key];
    }
    for (const d of filteredDetails) {
      if (d.direction === "received") {
        const row = ensure(d.member_name, d.colleague_name);
        row.receiverSeconds += d.seconds;
        row.receiverCount += 1;
        row.entries.push(d);
      } else if (d.direction === "helped") {
        const row = ensure(d.colleague_name, d.member_name);
        row.helperSeconds += d.seconds;
        row.helperCount += 1;
        row.entries.push(d);
      }
    }
    return Object.values(pairs).map((row) => {
      const delta = row.helperSeconds - row.receiverSeconds;
      let status = "Review";
      if (row.receiverCount === 0) status = "Missing receiver entry";
      else if (row.helperCount === 0) status = "Missing helper entry";
      else if (Math.round(row.receiverSeconds) === Math.round(row.helperSeconds)) status = "Matched";
      return { ...row, delta, status };
    }).sort((a, b) => {
      const aPriority = a.status === "Matched" ? 1 : 0;
      const bPriority = b.status === "Matched" ? 1 : 0;
      if (aPriority !== bPriority) return aPriority - bPriority;
      return Math.abs(b.delta) - Math.abs(a.delta) || a.receiver.localeCompare(b.receiver) || a.helper.localeCompare(b.helper);
    });
  }, [filteredDetails]);

  const reconciliationSummary = useMemo(() => {
    const counts = { Matched: 0, Review: 0, "Missing receiver entry": 0, "Missing helper entry": 0 };
    for (const row of reconciliationRows) counts[row.status] = (counts[row.status] || 0) + 1;
    return counts;
  }, [reconciliationRows]);

  const helpTrendRows = useMemo(() => {
    if (!activeRange.start || !activeRange.end) return [];
    const dayCount = Math.max(1, Math.floor((activeRange.end.getTime() - activeRange.start.getTime()) / 86400000) + 1);
    const mode = dayCount <= 31 ? "daily" : dayCount <= 120 ? "weekly" : "monthly";
    const buckets = new Map();

    const keyFor = (date) => {
      const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
      if (mode === "monthly") return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
      if (mode === "weekly") return localDateKeyFromDate(startOfLocalWeek(d));
      return localDateKeyFromDate(d);
    };

    const cursor = new Date(activeRange.start.getFullYear(), activeRange.start.getMonth(), activeRange.start.getDate());
    const last = new Date(activeRange.end.getFullYear(), activeRange.end.getMonth(), activeRange.end.getDate());
    while (cursor <= last) {
      const key = keyFor(cursor);
      if (!buckets.has(key)) buckets.set(key, { period_start: key, helped_seconds: 0, received_seconds: 0 });
      if (mode === "monthly") cursor.setMonth(cursor.getMonth() + 1, 1);
      else if (mode === "weekly") cursor.setDate(cursor.getDate() + 7);
      else cursor.setDate(cursor.getDate() + 1);
    }

    for (const d of filteredDetails) {
      const dt = new Date(d.created_at);
      if (!Number.isFinite(dt.getTime())) continue;
      const key = keyFor(dt);
      if (!buckets.has(key)) buckets.set(key, { period_start: key, helped_seconds: 0, received_seconds: 0 });
      const row = buckets.get(key);
      if (d.direction === "helped") row.helped_seconds += Number(d.seconds || 0);
      else row.received_seconds += Number(d.seconds || 0);
    }
    return Array.from(buckets.values()).sort((a, b) => a.period_start.localeCompare(b.period_start));
  }, [filteredDetails, activeRange]);

  function HelpTrendChart({ rows = [], compact = false }) {
    if (!rows.length) return <div className="cb-empty">No help activity in this period.</div>;
    const width = compact ? 760 : 980, height = compact ? 150 : 220, padL = 46, padR = 18, padT = 18, padB = compact ? 28 : 36;
    const maxValue = Math.max(1, ...rows.flatMap((r) => [Number(r.helped_seconds || 0), Number(r.received_seconds || 0)]));
    const plotW = width - padL - padR, plotH = height - padT - padB;
    const x = (i) => padL + (rows.length === 1 ? plotW / 2 : (i / (rows.length - 1)) * plotW);
    const y = (v) => padT + plotH - (Number(v || 0) / maxValue) * plotH;
    const points = (key) => rows.map((r, i) => `${x(i)},${y(r[key])}`).join(" ");
    const maxLabels = compact ? 6 : 10;
    const labelEvery = Math.max(1, Math.ceil(rows.length / maxLabels));
    return <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMinYMid meet" style={{ width: "100%", height: compact ? 155 : 220, display: "block" }} role="img" aria-label="Recorded help activity trend">
      {[0, .25, .5, .75, 1].map((f) => { const yy = padT + plotH - plotH * f; return <g key={f}><line x1={padL} x2={width-padR} y1={yy} y2={yy} stroke="#E7ECF2"/><text x="2" y={yy+4} fontSize="9" fill="#718096">{formatHM(maxValue*f)}</text></g>; })}
      <polyline fill="none" stroke="#245C43" strokeWidth="2.5" points={points("helped_seconds")}/><polyline fill="none" stroke="#2467D7" strokeWidth="2.5" points={points("received_seconds")}/>{rows.map((r, i) => <g key={r.period_start}><circle cx={x(i)} cy={y(r.helped_seconds)} r="3" fill="#245C43"/><circle cx={x(i)} cy={y(r.received_seconds)} r="3" fill="#2467D7"/>{(i % labelEvery === 0 || i === rows.length - 1) && <text x={x(i)} y={height-9} textAnchor="middle" fontSize="8.8" fill="#718096">{new Date(`${r.period_start}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</text>}</g>)}
    </svg>;
  }

  const expandedDailyRows = useMemo(() => {
    if (!expandedPair) return [];
    const pair = reconciliationRows.find((r) => r.key === expandedPair);
    if (!pair) return [];
    const byDay = {};
    for (const e of pair.entries) {
      const key = localDateKeyFromDate(new Date(e.created_at));
      if (!byDay[key]) byDay[key] = { date: key, receiverSeconds: 0, receiverCount: 0, helperSeconds: 0, helperCount: 0 };
      if (e.direction === "received") {
        byDay[key].receiverSeconds += e.seconds;
        byDay[key].receiverCount += 1;
      } else {
        byDay[key].helperSeconds += e.seconds;
        byDay[key].helperCount += 1;
      }
    }
    return Object.values(byDay).map((day) => {
      const delta = day.helperSeconds - day.receiverSeconds;
      let status = "Review";
      if (day.receiverCount === 0) status = "Missing receiver entry";
      else if (day.helperCount === 0) status = "Missing helper entry";
      else if (Math.round(day.receiverSeconds) === Math.round(day.helperSeconds)) status = "Matched";
      return { ...day, delta, status };
    }).sort((a, b) => b.date.localeCompare(a.date));
  }, [expandedPair, reconciliationRows]);

  useEffect(() => { setExpandedPair(null); }, [periodMode, customFrom, customTo, personFilter]);

  function statusBadge(status) {
    const matched = status === "Matched";
    const missing = status.startsWith("Missing");
    const border = matched ? "#b7e4c7" : missing ? "#f3c7c7" : "#f4d58d";
    const background = matched ? "#effaf3" : missing ? "#fff3f3" : "#fff8e8";
    const color = matched ? "#176b3a" : missing ? "#a33a3a" : "#986000";
    return <span style={{ display: "inline-flex", alignItems: "center", border: `1px solid ${border}`, background, color, borderRadius: 999, padding: "2px 8px", fontSize: 11, fontWeight: 700 }}>{status}</span>;
  }

  return (
    <div style={{ position: "relative" }}>
      <div className="cb-page-head">
        <div>
          <div className="cb-page-title cb-serif">Help activity</div>
          <div className="cb-page-sub">Who's been helping out, and who's been getting help. Feeds future reporting, nothing here affects billing.</div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 14, alignItems: "flex-end", marginBottom: 18, flexWrap: "wrap", minHeight: 64 }}>
        <div style={{ flex: "0 0 auto" }}>
          <div className="cb-label">Period</div>
          <div className="cb-tabs">
            {[['today','Today'],['this_week','This week'],['last_week','Last week'],['this_month','This month'],['last_month','Last month'],['custom','Custom']].map(([value, label]) => (
              <button key={value} className={`cb-tab ${periodMode === value ? "active" : ""}`} onClick={() => setPeriodMode(value)}>{label}</button>
            ))}
          </div>
        </div>

        {periodMode === "custom" && <div style={{ display: "flex", alignItems: "flex-end", gap: 8, flex: "0 0 auto" }}>
          <div><div className="cb-label">From</div><input className="cb-input" type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} style={{ width: 145 }} /></div>
          <span style={{ color: "var(--ink-faint)", paddingBottom: 10 }}>to</span>
          <div><div className="cb-label">To</div><input className="cb-input" type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} style={{ width: 145 }} /></div>
        </div>}

        <div style={{ width: 210, flex: "0 0 auto" }}><div className="cb-label">Person</div><select className="cb-select" value={personFilter} onChange={(e) => setPersonFilter(e.target.value)} style={{ width: "100%" }}><option value="all">All people</option>{helpPeople.map((name) => <option key={name} value={name}>{name}</option>)}</select></div>

        <button className="cb-btn cb-btn-sm" onClick={() => loadReports(true)} disabled={isRefreshing} style={{ height: 36, padding: "0 12px", flex: "0 0 auto" }}><RotateCcw size={13} />{isRefreshing ? "Refreshing…" : "Refresh"}</button>
      </div>

      {detailsError && <div className="cb-empty">Could not load this right now.</div>}
      {!detailsError && details === null && <TableSkeleton rows={4} />}
      {!detailsError && details !== null && filteredDetails.length === 0 && (
        <div className="cb-empty">No help was logged in this period.</div>
      )}

      {!detailsError && details !== null && filteredDetails.length > 0 && <>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 10, marginBottom: 14 }}>
          {[
            ["Time spent helping", formatHM(helpSummary.helpedSeconds), helpSummary.topHelper ? `Top helper: ${helpSummary.topHelper.member_name}` : "Recorded help given"],
            ["Time received help", formatHM(helpSummary.receivedSeconds), helpSummary.mostSupported ? `Most supported: ${helpSummary.mostSupported.member_name}` : "Recorded help received"],
            ["Net recorded support", helpSummary.netSeconds === 0 ? "0m" : `${helpSummary.netSeconds > 0 ? "+" : "−"}${formatHM(Math.abs(helpSummary.netSeconds))}`, "Helping minus help received"],
            ["Average help entry", formatHM(helpSummary.averageEntrySeconds), "Average duration of a recorded help entry"],
          ].map(([label, value, detail]) => <div key={label} style={{ border: "1px solid var(--line)", borderRadius: 10, background: "var(--paper)", padding: "13px 15px", minWidth: 0 }}><div className="cb-hint" style={{ fontWeight: 650 }}>{label}</div><div className="cb-serif" style={{ fontSize: 23, fontWeight: 700, marginTop: 3 }}>{value}</div><div className="cb-hint" style={{ marginTop: 4, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{detail}</div></div>)}
        </div>

        <div style={{ border: "1px solid var(--line)", borderRadius: 10, background: "var(--paper)", padding: 16, marginBottom: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 4 }}><div className="cb-group-title">Help trend</div><div style={{ display: "flex", gap: 14, fontSize: 10.5, color: "var(--ink-soft)" }}><span><span style={{ display: "inline-block", width: 14, borderTop: "2px solid #245C43", marginRight: 5, verticalAlign: "middle" }}/>Helping</span><span><span style={{ display: "inline-block", width: 14, borderTop: "2px solid #2467D7", marginRight: 5, verticalAlign: "middle" }}/>Receiving help</span></div></div>
          <div className="cb-hint" style={{ marginBottom: 6 }}>Trend is based on recorded help entries in the selected period{personFilter !== "all" ? ` for ${personFilter}` : ""}.</div>
          <HelpTrendChart rows={helpTrendRows} />
        </div>

        <div className="cb-group-head" style={{ justifyContent: "flex-start", gap: 8 }}><div className="cb-group-title">Help activity</div><div className="cb-group-count">{summaryRows.length}</div></div>
        <div className="cb-table-wrap">
          <table className="cb-table" style={{ tableLayout: "fixed", width: "100%" }}>
            <colgroup><col style={{ width: "24%" }} /><col style={{ width: "17%" }} /><col style={{ width: "17%" }} /><col style={{ width: "14%" }} /><col style={{ width: "12%" }} /><col style={{ width: "8%" }} /><col style={{ width: "8%" }} /></colgroup>
            <thead><tr>
              <th>Person</th>
              <th className="num" style={{ cursor: "pointer" }} onClick={() => setSortBy("helped_seconds")}>Time spent helping{sortBy === "helped_seconds" ? " ↓" : ""}</th>
              <th className="num" style={{ cursor: "pointer" }} onClick={() => setSortBy("received_seconds")}>Time received help{sortBy === "received_seconds" ? " ↓" : ""}</th>
              <th className="num" style={{ cursor: "pointer" }} onClick={() => setSortBy("net_support_seconds")} title="Recorded time helping minus recorded time receiving help">Net recorded support{sortBy === "net_support_seconds" ? " ↓" : ""}</th>
              <th className="num">Avg help entry</th><th className="num">Times helped</th><th className="num">Times received</th>
            </tr></thead>
            <tbody>{summaryRows.map((r) => <tr key={r.member_name}><td>{r.member_name}</td><td className="num cb-mono">{formatHM(r.helped_seconds)}</td><td className="num cb-mono">{formatHM(r.received_seconds)}</td><td className="num cb-mono">{r.net_support_seconds === 0 ? "0m" : `${r.net_support_seconds > 0 ? "+" : "−"}${formatHM(Math.abs(r.net_support_seconds))}`}</td><td className="num cb-mono">{formatHM(r.average_entry_seconds)}</td><td className="num cb-mono">{r.helped_count}</td><td className="num cb-mono">{r.received_count}</td></tr>)}</tbody>
          </table>
        </div>

        <div className="cb-group-head" style={{ marginTop: 30, justifyContent: "flex-start", gap: 8 }}><div className="cb-group-title">Help reconciliation</div><div className="cb-group-count">{reconciliationRows.length}</div></div>
        <div className="cb-hint" style={{ marginBottom: 10 }}>Compares what the receiver logged against what the helper logged for the same pairing. Matching is based on total duration, so one 60-minute entry can reconcile with two 30-minute entries.</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}><span className="cb-hint" style={{ border: "1px solid #b7e4c7", background: "#effaf3", color: "#176b3a", borderRadius: 999, padding: "4px 9px", fontWeight: 700 }}>Matched {reconciliationSummary.Matched || 0}</span><span className="cb-hint" style={{ border: "1px solid #f4d58d", background: "#fff8e8", color: "#986000", borderRadius: 999, padding: "4px 9px", fontWeight: 700 }}>Review {reconciliationSummary.Review || 0}</span><span className="cb-hint" style={{ border: "1px solid #f3c7c7", background: "#fff3f3", color: "#a33a3a", borderRadius: 999, padding: "4px 9px", fontWeight: 700 }}>Missing receiver {reconciliationSummary["Missing receiver entry"] || 0}</span><span className="cb-hint" style={{ border: "1px solid #f3c7c7", background: "#fff3f3", color: "#a33a3a", borderRadius: 999, padding: "4px 9px", fontWeight: 700 }}>Missing helper {reconciliationSummary["Missing helper entry"] || 0}</span></div>
        <div className="cb-table-wrap">
          <table className="cb-table" style={{ tableLayout: "fixed", width: "100%" }}>
            <colgroup><col style={{ width: "20%" }} /><col style={{ width: "20%" }} /><col style={{ width: "18%" }} /><col style={{ width: "18%" }} /><col style={{ width: "10%" }} /><col style={{ width: "14%" }} /></colgroup>
            <thead><tr><th>Receiver</th><th>Helper</th><th className="num">Receiver reported</th><th className="num">Helper reported</th><th className="num">Difference</th><th>Status</th></tr></thead>
            <tbody>{reconciliationRows.map((r) => <Fragment key={r.key}>
              <tr className="cb-row-clickable" onClick={() => setExpandedPair(expandedPair === r.key ? null : r.key)} style={{ background: expandedPair === r.key ? "var(--paper)" : undefined }}>
                <td>{expandedPair === r.key ? "▾" : "▸"} {r.receiver}</td><td>{r.helper}</td>
                <td className="num cb-mono">{formatHM(r.receiverSeconds)} · {r.receiverCount}x</td>
                <td className="num cb-mono">{formatHM(r.helperSeconds)} · {r.helperCount}x</td>
                <td className="num cb-mono">{r.delta === 0 ? "0m" : `${r.delta > 0 ? "+" : "−"}${formatHM(Math.abs(r.delta))}`}</td>
                <td>{statusBadge(r.status)}</td>
              </tr>
              {expandedPair === r.key && <tr><td colSpan={6} style={{ padding: 0, background: "var(--paper)" }}><div style={{ padding: "12px 16px 16px 32px" }}>
                <div className="cb-hint" style={{ marginBottom: 8 }}>Daily comparison for {r.receiver} and {r.helper}</div>
                {expandedDailyRows.length > 1 && <div style={{ marginBottom: 10, border: "1px solid var(--line)", borderRadius: 8, padding: "8px 10px", background: "#fff" }}><div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center" }}><strong style={{ fontSize: 11.5 }}>Pair trend</strong><span className="cb-hint">Helper reported vs receiver reported</span></div><HelpTrendChart compact rows={[...expandedDailyRows].reverse().map((day) => ({ period_start: day.date, helped_seconds: day.helperSeconds, received_seconds: day.receiverSeconds }))} /></div>}
                <table className="cb-table" style={{ background: "transparent" }}><thead><tr><th>Date</th><th className="num">Receiver reported</th><th className="num">Helper reported</th><th className="num">Difference</th><th>Status</th></tr></thead>
                  <tbody>{expandedDailyRows.map((day) => <tr key={day.date}><td>{formatDate(`${day.date}T12:00:00`)}</td><td className="num cb-mono">{formatHM(day.receiverSeconds)} · {day.receiverCount}x</td><td className="num cb-mono">{formatHM(day.helperSeconds)} · {day.helperCount}x</td><td className="num cb-mono">{day.delta === 0 ? "0m" : `${day.delta > 0 ? "+" : "−"}${formatHM(Math.abs(day.delta))}`}</td><td>{statusBadge(day.status)}</td></tr>)}</tbody>
                </table>
              </div></td></tr>}
            </Fragment>)}</tbody>
          </table>
        </div>

        <div className="cb-group-head" style={{ marginTop: 30, justifyContent: "flex-start", gap: 8 }}><div className="cb-group-title">Individual entries</div><div className="cb-group-count">{filteredDetails.length}</div></div>
        <div className="cb-table-wrap" style={{ overflowX: "hidden" }}>
          <table className="cb-table" style={{ tableLayout: "fixed", width: "100%", minWidth: 0 }}>
            <colgroup><col style={{ width: "11%" }} /><col style={{ width: "13%" }} /><col style={{ width: "12%" }} /><col style={{ width: "42%" }} /><col style={{ width: "8%" }} /><col style={{ width: "11%" }} /><col style={{ width: "3%" }} /></colgroup>
            <thead><tr><th>Person</th><th>Action</th><th>Colleague</th><th>Context</th><th className="num">Duration</th><th>When</th><th></th></tr></thead>
            <tbody>{filteredDetails.map((d) => <tr key={d.id}>
              <td>{d.member_name}</td><td>{d.direction === "helped" ? "Helped" : "Received"}</td><td>{d.colleague_name}</td><td>{d.context || "—"}</td><td className="num cb-mono">{formatHM(d.seconds)}{d.adjusted && <span title="This time was edited before confirming" style={{ color: "var(--amber)", marginLeft: 4 }}>*</span>}</td><td>{formatDate(d.created_at)}</td><td><button className="cb-icon-btn cb-btn-danger" title="Delete" onClick={() => deleteEntry(d)}><Trash2 size={13} /></button></td>
            </tr>)}</tbody>
          </table>
        </div>
      </>}
    </div>
  );
}



function ManualOverridesReportView() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(false);
  const [periodMode, setPeriodMode] = useState("today");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [entryUserFilter, setEntryUserFilter] = useState("all");
  const [entryDayFilter, setEntryDayFilter] = useState("all");

  const activeRange = useMemo(() => {
    const now = new Date();
    if (periodMode === "today") {
      const from = localDayStart(now.getFullYear(), now.getMonth(), now.getDate());
      const to = localDayEnd(now.getFullYear(), now.getMonth(), now.getDate());
      return { fromIso: from.toISOString(), toIso: to.toISOString() };
    }
    if (periodMode === "custom") return dateRangeForCustom(customFrom, customTo);
    return dateRangeForPreset(periodMode);
  }, [periodMode, customFrom, customTo]);

  const load = useCallback(async (showRefreshing = false) => {
    if (!activeRange) {
      setRows([]);
      return;
    }
    if (showRefreshing) setIsRefreshing(true);
    setError(false);
    try {
      const data = await api.getExportRows("all", "all", activeRange.fromIso, activeRange.toIso, "all");
      setRows((data || []).filter((row) => row.adjusted && row.tracked_seconds != null));
    } catch (err) {
      setError(true);
    } finally {
      if (showRefreshing) setIsRefreshing(false);
    }
  }, [activeRange]);

  useEffect(() => { load(); }, [load]);

  const userRows = useMemo(() => {
    const grouped = new Map();
    for (const row of rows || []) {
      const name = row.tracked_by || "Unknown";
      const original = Number(row.tracked_seconds || 0);
      const final = Number(row.seconds || 0);
      const delta = final - original;
      if (!grouped.has(name)) grouped.set(name, { name, count: 0, added: 0, reduced: 0, absolute: 0, net: 0 });
      const item = grouped.get(name);
      item.count += 1;
      item.net += delta;
      item.absolute += Math.abs(delta);
      if (delta > 0) item.added += delta;
      if (delta < 0) item.reduced += Math.abs(delta);
    }
    return Array.from(grouped.values()).sort((a, b) => b.absolute - a.absolute || b.count - a.count || a.name.localeCompare(b.name));
  }, [rows]);

  const totals = useMemo(() => {
    let added = 0, reduced = 0;
    for (const row of rows || []) {
      const delta = Number(row.seconds || 0) - Number(row.tracked_seconds || 0);
      if (delta > 0) added += delta;
      if (delta < 0) reduced += Math.abs(delta);
    }
    return { count: (rows || []).length, users: userRows.length, added, reduced };
  }, [rows, userRows]);

  const [trendUser, setTrendUser] = useState("");
  const [trendHover, setTrendHover] = useState(null);
  const [trendPinned, setTrendPinned] = useState(null);

  useEffect(() => {
    if (!userRows.length) {
      if (trendUser) setTrendUser("");
      return;
    }
    if (!userRows.some((u) => u.name === trendUser)) setTrendUser(userRows[0].name);
  }, [userRows, trendUser]);

  const trendGranularity = useMemo(() => {
    if (periodMode === "this_month" || periodMode === "last_month") return "week";
    if (periodMode === "custom" && activeRange) {
      const start = new Date(activeRange.fromIso);
      const end = new Date(activeRange.toIso);
      const days = Math.max(1, Math.round((end - start) / 86400000) + 1);
      if (days > 62) return "month";
      if (days > 14) return "week";
    }
    return "day";
  }, [periodMode, activeRange]);

  const trend = useMemo(() => {
    if (!activeRange || !trendUser) return [];

    const start = new Date(activeRange.fromIso);
    const end = new Date(activeRange.toIso);
    start.setHours(0, 0, 0, 0);
    end.setHours(0, 0, 0, 0);

    const dateKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const shortDay = (d) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    const buckets = [];
    let cursor = new Date(start);

    while (cursor <= end) {
      const bucketStart = new Date(cursor);
      let bucketEnd = new Date(cursor);
      let label = shortDay(bucketStart);

      if (trendGranularity === "week") {
        const daysToSunday = (7 - bucketStart.getDay()) % 7;
        bucketEnd.setDate(bucketEnd.getDate() + daysToSunday);
        if (bucketEnd > end) bucketEnd = new Date(end);
        label = `${shortDay(bucketStart)}–${shortDay(bucketEnd)}`;
      } else if (trendGranularity === "month") {
        bucketEnd = new Date(bucketStart.getFullYear(), bucketStart.getMonth() + 1, 0);
        if (bucketEnd > end) bucketEnd = new Date(end);
        label = bucketStart.toLocaleDateString(undefined, { month: "short", year: "numeric" });
      }

      buckets.push({
        key: dateKey(bucketStart),
        startKey: dateKey(bucketStart),
        endKey: dateKey(bucketEnd),
        label,
        added: 0,
        reduced: 0,
      });

      cursor = new Date(bucketEnd);
      cursor.setDate(cursor.getDate() + 1);
    }

    for (const row of rows || []) {
      if ((row.tracked_by || "Unknown") !== trendUser) continue;
      const rowDate = row.date || (row.work_started_at ? localWorkDateKey(row.work_started_at) : "");
      if (!rowDate) continue;
      const bucket = buckets.find((b) => rowDate >= b.startKey && rowDate <= b.endKey);
      if (!bucket) continue;
      const delta = Number(row.seconds || 0) - Number(row.tracked_seconds || 0);
      if (delta > 0) bucket.added += delta;
      if (delta < 0) bucket.reduced += Math.abs(delta);
    }

    return buckets;
  }, [rows, activeRange, trendUser, trendGranularity]);

  const entryFilterUsers = useMemo(() => userRows.map((u) => u.name).sort((a, b) => a.localeCompare(b)), [userRows]);
  const entryFilterDays = useMemo(() => Array.from(new Set((rows || []).map((row) => row.date).filter(Boolean))).sort((a, b) => b.localeCompare(a)), [rows]);
  const filteredEntryRows = useMemo(() => (rows || []).filter((row) => {
    const name = row.tracked_by || "Unknown";
    if (entryUserFilter !== "all" && name !== entryUserFilter) return false;
    if (entryDayFilter !== "all" && row.date !== entryDayFilter) return false;
    return true;
  }), [rows, entryUserFilter, entryDayFilter]);

  useEffect(() => {
    if (entryUserFilter !== "all" && !entryFilterUsers.includes(entryUserFilter)) setEntryUserFilter("all");
  }, [entryFilterUsers, entryUserFilter]);

  useEffect(() => {
    if (entryDayFilter !== "all" && !entryFilterDays.includes(entryDayFilter)) setEntryDayFilter("all");
  }, [entryFilterDays, entryDayFilter]);

  const topUsers = userRows.slice(0, 5);
  const maxUserSeconds = Math.max(1, ...topUsers.map((u) => u.absolute));
  const trendMax = Math.max(1, ...trend.flatMap((d) => [d.added, d.reduced, Math.abs((d.added || 0) - (d.reduced || 0))]));
  const chartW = 720, chartH = 220, padL = 48, padR = 16, padT = 16, padB = 42;
  const addedColor = "#2E5C7A";
  const reducedColor = "#B5590F";
  const netTrendColor = "#7C3AED";
  const plotTop = padT;
  const plotBottom = chartH - padB;
  const plotHeight = plotBottom - plotTop;
  const zeroY = plotTop + plotHeight / 2;
  const slotWidth = trend.length ? (chartW - padL - padR) / trend.length : (chartW - padL - padR);
  const barWidth = Math.max(6, Math.min(24, slotWidth * 0.28));
  const trendX = (i) => padL + slotWidth * (i + 0.5);
  const magnitudeY = (seconds) => (Math.abs(Number(seconds || 0)) / trendMax) * (plotHeight / 2);
  const netY = (d) => zeroY - (((d.added || 0) - (d.reduced || 0)) / trendMax) * (plotHeight / 2);
  const netLinePoints = trend.map((d, i) => `${trendX(i)},${netY(d)}`).join(" ");

  function signedDuration(seconds) {
    if (Math.abs(seconds) < 1) return "0m";
    return `${seconds > 0 ? "+" : "−"}${formatHM(Math.abs(seconds))}`;
  }

  return (
    <div>
      <div className="cb-page-head">
        <div>
          <div className="cb-page-title cb-serif">Manual overrides</div>
          <div className="cb-page-sub">Manual time changes, including forgotten-time recovery. This report reads existing submitted entries and does not change recorded time.</div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 14, alignItems: "flex-end", marginBottom: 18, flexWrap: "wrap", minHeight: 64 }}>
        <div style={{ flex: "0 0 auto" }}>
          <div className="cb-label">Period</div>
          <div className="cb-tabs">
            {[["today","Today"],["this_week","This week"],["last_week","Last week"],["this_month","This month"],["last_month","Last month"],["custom","Custom"]].map(([value, label]) => (
              <button key={value} className={`cb-tab ${periodMode === value ? "active" : ""}`} onClick={() => setPeriodMode(value)}>{label}</button>
            ))}
          </div>
        </div>
        {periodMode === "custom" && <div style={{ display: "flex", alignItems: "flex-end", gap: 8, flex: "0 0 auto" }}>
          <div><div className="cb-label">From</div><input className="cb-input" type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} style={{ width: 145 }} /></div>
          <span style={{ color: "var(--ink-faint)", paddingBottom: 10 }}>to</span>
          <div><div className="cb-label">To</div><input className="cb-input" type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} style={{ width: 145 }} /></div>
        </div>}
        <button className="cb-btn cb-btn-sm" onClick={() => load(true)} disabled={isRefreshing || !activeRange} style={{ height: 36, padding: "0 12px", flex: "0 0 auto" }}><RotateCcw size={13} />{isRefreshing ? "Refreshing…" : "Refresh"}</button>
      </div>

      {error && <div className="cb-empty">Could not load manual overrides.</div>}
      {!error && rows === null && <TableSkeleton rows={4} />}
      {!error && rows !== null && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12, marginBottom: 20 }}>
            {[
              ["Override entries", totals.count],
              ["Time added", formatHM(totals.added)],
              ["Time reduced", formatHM(totals.reduced)],
              ["Users overriding", totals.users],
            ].map(([label, value]) => <div key={label} style={{ border: "1px solid var(--line)", borderRadius: 10, background: "var(--paper)", padding: "14px 16px" }}><div className="cb-hint" style={{ marginBottom: 5 }}>{label}</div><div style={{ fontSize: 23, fontWeight: 750, color: "var(--ink)" }}>{value}</div></div>)}
          </div>

          {rows.length === 0 ? <div className="cb-empty">No manually overridden entries were submitted in this period.</div> : <>
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1.35fr)", gap: 16, marginBottom: 24 }}>
              <div style={{ border: "1px solid var(--line)", borderRadius: 10, background: "var(--paper)", padding: 16 }}>
                <div className="cb-group-title">Manual adjustment activity by user</div>
                <div className="cb-hint" style={{ margin: "3px 0 16px" }}>
                  The bar and “total changed” show all time touched by manual edits (time added + time reduced). They do not mean the user's recorded time increased by that amount. Net change shows the final effect on recorded time.
                </div>
                {topUsers.map((u) => <div key={u.name} style={{ display: "grid", gridTemplateColumns: "minmax(170px, 0.95fr) minmax(80px, 1.5fr) 165px", alignItems: "center", gap: 10, marginBottom: 11 }}>
                  <div style={{ lineHeight: 1.25, overflowWrap: "anywhere" }}>{u.name}</div>
                  <div style={{ height: 9, background: "var(--paper-soft)", borderRadius: 999, overflow: "hidden" }} title={`${formatHM(u.absolute)} total changed`}><div style={{ width: `${Math.max(3, (u.absolute / maxUserSeconds) * 100)}%`, height: "100%", background: "var(--green)", borderRadius: 999 }} /></div>
                  <div style={{ textAlign: "right", minWidth: 0 }}>
                    <div style={{ fontSize: 16, fontWeight: 750, lineHeight: 1.15 }} className="cb-mono">Net {signedDuration(u.net)}</div>
                    <div className="cb-hint" style={{ marginTop: 3, whiteSpace: "nowrap" }}>{formatHM(u.absolute)} total changed</div>
                  </div>
                </div>)}
              </div>

              <div style={{ border: "1px solid var(--line)", borderRadius: 10, background: "var(--paper)", padding: 16, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 8 }}>
                  <div>
                    <div className="cb-group-title">Override trend over time</div>
                    <div className="cb-hint" style={{ marginTop: 3 }}>{trendGranularity === "day" ? "Daily" : trendGranularity === "week" ? "Weekly" : "Monthly"} time added and reduced, with net change shown as a line. Periods with no manual adjustment stay at zero.</div>
                  </div>
                  <div style={{ width: 260, maxWidth: "42%", flex: "0 0 auto" }}>
                    <SearchableSelect
                      options={userRows.map((u) => ({ ...u, id: u.name }))}
                      value={trendUser}
                      onChange={setTrendUser}
                      placeholder="Search user..."
                      getLabel={(u) => u.name}
                    />
                  </div>
                </div>
                {trend.length <= 1 ? <div className="cb-empty" style={{ minHeight: 220, display: "grid", placeItems: "center" }}>Choose a multi-day period to see a trend.</div> : <>
                  <div style={{ position: "relative" }} onMouseLeave={() => setTrendHover(null)}>
                  <svg viewBox={`0 0 ${chartW} ${chartH}`} style={{ width: "100%", height: 220, display: "block" }} role="img" aria-label={`Manual override trend for ${trendUser}`}>
                    {[plotTop, zeroY, plotBottom].map((y) => <line key={y} x1={padL} x2={chartW - padR} y1={y} y2={y} stroke="var(--line)" strokeWidth="1" />)}
                    <text x={padL - 8} y={plotTop + 4} fontSize="10" fill="var(--ink-faint)" textAnchor="end">{formatHM(trendMax)}</text>
                    <text x={padL - 8} y={zeroY + 4} fontSize="10" fill="var(--ink-faint)" textAnchor="end">0m</text>
                    <text x={padL - 8} y={plotBottom + 4} fontSize="10" fill="var(--ink-faint)" textAnchor="end">−{formatHM(trendMax)}</text>
                    {trend.map((d, i) => {
                      const x = trendX(i);
                      const addedHeight = magnitudeY(d.added);
                      const reducedHeight = magnitudeY(d.reduced);
                      const labelEvery = trend.length <= 7 ? 1 : trend.length <= 14 ? 2 : Math.ceil(trend.length / 7);
                      const showLabel = i === 0 || i === trend.length - 1 || i % labelEvery === 0;
                      const hitLeft = padL + slotWidth * i;
                      const hovered = (trendHover || trendPinned)?.key === d.key;
                      const net = (d.added || 0) - (d.reduced || 0);
                      return <Fragment key={d.key}>
                        {hovered && <line x1={x} x2={x} y1={plotTop} y2={plotBottom} stroke="var(--line-strong, #cbd5cf)" strokeWidth="1" strokeDasharray="3 4" />}
                        {addedHeight > 0 && <rect x={x - barWidth - 1} y={zeroY - addedHeight} width={barWidth} height={addedHeight} rx="2" fill={addedColor} />}
                        {reducedHeight > 0 && <rect x={x + 1} y={zeroY} width={barWidth} height={reducedHeight} rx="2" fill={reducedColor} />}
                        <rect
                          x={hitLeft}
                          y={plotTop}
                          width={Math.max(8, slotWidth)}
                          height={plotHeight}
                          fill="transparent"
                          style={{ cursor: "pointer" }}
                          onMouseEnter={() => setTrendHover({ key: d.key, label: d.label, added: d.added, reduced: d.reduced, net, x })}
                          onMouseMove={() => setTrendHover({ key: d.key, label: d.label, added: d.added, reduced: d.reduced, net, x })}
                          onClick={() => {
                            const point = { key: d.key, label: d.label, added: d.added, reduced: d.reduced, net, x };
                            setTrendPinned((current) => current?.key === d.key ? null : point);
                          }}
                        />
                        {showLabel && <text x={x} y={chartH - 13} fontSize="10" fill="var(--ink-faint)" textAnchor="middle">{d.label}</text>}
                      </Fragment>;
                    })}
                    <polyline fill="none" stroke={netTrendColor} strokeWidth="2.8" strokeLinejoin="round" strokeLinecap="round" points={netLinePoints} />
                    {trend.map((d, i) => {
                      const x = trendX(i);
                      const hovered = (trendHover || trendPinned)?.key === d.key;
                      return <circle key={`net-${d.key}`} cx={x} cy={netY(d)} r={hovered ? "4.6" : "3.2"} fill={netTrendColor} />;
                    })}
                  </svg>
                  {(trendHover || trendPinned) && <div style={{
                    position: "absolute",
                    left: `clamp(92px, ${(((trendHover || trendPinned).x) / chartW) * 100}%, calc(100% - 92px))`,
                    top: 10,
                    transform: "translateX(-50%)",
                    pointerEvents: "none",
                    background: "var(--ink)",
                    color: "var(--paper)",
                    borderRadius: 8,
                    padding: "7px 9px",
                    boxShadow: "0 6px 18px rgba(0,0,0,.14)",
                    minWidth: 145,
                    zIndex: 2,
                    fontSize: 11.5,
                    lineHeight: 1.35,
                  }}>
                    <div style={{ fontWeight: 750, marginBottom: 4 }}>{(trendHover || trendPinned).label}</div>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}><span>Time added</span><span className="cb-mono">{formatHM((trendHover || trendPinned).added)}</span></div>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}><span>Time reduced</span><span className="cb-mono">{formatHM((trendHover || trendPinned).reduced)}</span></div>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginTop: 2, paddingTop: 2, borderTop: "1px solid rgba(255,255,255,.16)" }}><span>Net change</span><span className="cb-mono">{signedDuration((trendHover || trendPinned).net)}</span></div>
                  </div>}
                  </div>
                  <div style={{ display: "flex", gap: 18, flexWrap: "wrap", marginTop: -4 }}>
                    <span className="cb-hint" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 12, height: 9, borderRadius: 2, background: addedColor }} />Time added</span>
                    <span className="cb-hint" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 12, height: 9, borderRadius: 2, background: reducedColor }} />Time reduced</span>
                    <span className="cb-hint" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 18, height: 3, borderRadius: 999, background: netTrendColor }} />Net change</span>
                  </div>
                </>}
              </div>
            </div>

            <div className="cb-group-head" style={{ justifyContent: "flex-start", gap: 8 }}><div className="cb-group-title">User summary</div><div className="cb-group-count">{userRows.length}</div></div>
            <div className="cb-table-wrap" style={{ marginBottom: 24 }}>
              <table className="cb-table" style={{ tableLayout: "fixed", width: "100%" }}>
                <colgroup><col style={{ width: "34%" }} /><col style={{ width: "13%" }} /><col style={{ width: "18%" }} /><col style={{ width: "18%" }} /><col style={{ width: "17%" }} /></colgroup>
                <thead><tr><th>Person</th><th className="num">Overrides</th><th className="num">Time added</th><th className="num">Time reduced</th><th className="num">Net change</th></tr></thead>
                <tbody>{userRows.map((u) => <tr key={u.name}><td>{u.name}</td><td className="num cb-mono">{u.count}</td><td className="num cb-mono">{formatHM(u.added)}</td><td className="num cb-mono">{formatHM(u.reduced)}</td><td className="num cb-mono">{signedDuration(u.net)}</td></tr>)}</tbody>
              </table>
            </div>

            <div className="cb-group-head" style={{ alignItems: "flex-end", gap: 12, flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginRight: "auto" }}><div className="cb-group-title">Override entries</div><div className="cb-group-count">{filteredEntryRows.length}{filteredEntryRows.length !== rows.length ? ` / ${rows.length}` : ""}</div></div>
              <div style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
                <div>
                  <div className="cb-label">Day</div>
                  <select className="cb-select" value={entryDayFilter} onChange={(e) => setEntryDayFilter(e.target.value)} style={{ width: 170 }}>
                    <option value="all">All days</option>
                    {entryFilterDays.map((day) => <option key={day} value={day}>{formatDate(`${day}T12:00:00`)}</option>)}
                  </select>
                </div>
                <div>
                  <div className="cb-label">User</div>
                  <select className="cb-select" value={entryUserFilter} onChange={(e) => setEntryUserFilter(e.target.value)} style={{ width: 220 }}>
                    <option value="all">All users</option>
                    {entryFilterUsers.map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                </div>
              </div>
            </div>
            <div className="cb-hint" style={{ marginBottom: 10 }}>Manual changes include submission-time overrides and time explicitly recovered after a user confirms they forgot to start a timer. Recovered time is flagged separately.</div>
            <div className="cb-table-wrap" style={{ overflowX: "hidden" }}>
              <table className="cb-table" style={{ tableLayout: "fixed", width: "100%", minWidth: 0 }}>
                <colgroup><col style={{ width: "7%" }} /><col style={{ width: "10%" }} /><col style={{ width: "11%" }} /><col style={{ width: "13%" }} /><col style={{ width: "13%" }} /><col style={{ width: "17%" }} /><col style={{ width: "6%" }} /><col style={{ width: "6%" }} /><col style={{ width: "8%" }} /><col style={{ width: "9%" }} /></colgroup>
                <thead><tr><th>Date</th><th>Person</th><th>Client</th><th>Task</th><th>Type</th><th>Note</th><th className="num">Tracked</th><th className="num">Final</th><th className="num" style={{ paddingRight: 16 }}>Difference</th><th style={{ paddingLeft: 16 }}>Submitted</th></tr></thead>
                <tbody>{filteredEntryRows.map((row) => {
                  const delta = Number(row.seconds || 0) - Number(row.tracked_seconds || 0);
                  return <tr key={row.id}><td>{row.date ? formatDate(`${row.date}T12:00:00`) : "—"}</td><td>{row.tracked_by || "—"}</td><td>{row.client || "—"}</td><td>{row.task || "—"}</td><td style={{ whiteSpace: "normal" }}>{row.adjustment_type || "Manual override"}</td><td style={{ whiteSpace: "normal", overflowWrap: "anywhere" }}>{row.note || "—"}</td><td className="num cb-mono">{formatHM(Number(row.tracked_seconds || 0))}</td><td className="num cb-mono">{formatHM(Number(row.seconds || 0))}</td><td className="num cb-mono" style={{ color: delta > 0 ? "var(--amber)" : delta < 0 ? "var(--green)" : undefined, paddingRight: 16 }}>{signedDuration(delta)}</td><td style={{ paddingLeft: 16, whiteSpace: "normal" }}>{row.submitted_at ? formatDate(row.submitted_at) : "—"}</td></tr>;
                })}</tbody>
              </table>
              {filteredEntryRows.length === 0 && <div className="cb-empty">No override entries match these filters.</div>}
            </div>
          </>}
        </>
      )}
    </div>
  );
}

function InactivityAuditView({ members = [], pods = [] }) {
  const localDate = (d) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  };
  const today = new Date();
  const weekAgo = new Date();
  weekAgo.setDate(today.getDate() - 6);
  const todayKey = localDate(today);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const yesterdayKey = localDate(yesterday);
  const [dateMode, setDateMode] = useState("today");
  const [dateFrom, setDateFrom] = useState(localDate(weekAgo));
  const [dateTo, setDateTo] = useState(todayKey);

  const auditDateRange = useMemo(() => {
    if (dateMode === "today") return { from: todayKey, to: todayKey };
    if (dateMode === "yesterday") return { from: yesterdayKey, to: yesterdayKey };
    if (dateMode === "custom") return { from: dateFrom, to: dateTo };
    const range = dateRangeForPreset(dateMode);
    if (!range) return { from: todayKey, to: todayKey };
    return { from: localDate(new Date(range.fromIso)), to: localDate(new Date(range.toIso)) };
  }, [dateMode, dateFrom, dateTo, todayKey, yesterdayKey]);
  const [enabled, setEnabled] = useState(null);
  const [events, setEvents] = useState(null);
  const [activityRows, setActivityRows] = useState(null);
  const [personId, setPersonId] = useState("");
  const [podId, setPodId] = useState("");
  const [groupByTimezone, setGroupByTimezone] = useState(true);
  const [error, setError] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const load = useCallback(async (showRefreshing = false) => {
    if (showRefreshing) setIsRefreshing(true);
    setError(false);
    try {
      const [status, activity] = await Promise.all([
        api.getInactivityAuditStatus(),
        api.getAuditActivitySummary(auditDateRange.from, auditDateRange.to),
      ]);
      setEnabled(!!status.enabled);
      setActivityRows(activity);
      setEvents(status.enabled ? await api.getInactivityEvents(auditDateRange.from, auditDateRange.to) : []);
    } catch (err) {
      setError(true);
    } finally {
      if (showRefreshing) setIsRefreshing(false);
    }
  }, [auditDateRange]);

  useEffect(() => { load(); }, [load]);

  // The server still decides which records this user may receive. A pod
  // selection only narrows the existing results via the permitted directory.
  const podOptions = useMemo(() => auditPodOptions(members, pods), [members, pods]);
  const visibleMembers = useMemo(() => auditMembersForPod(members, podId), [members, podId]);
  useEffect(() => {
    if (podId && !podOptions.some(option => option.id === podId)) {
      setPodId(""); setPersonId("");
    } else if (personId && !visibleMembers.some(member => String(member.id) === personId)) {
      setPersonId("");
    }
  }, [podOptions, podId, personId, visibleMembers]);
  const filteredActivityRows = useMemo(
    () => filterAuditRecords(activityRows || [], members, podId, personId),
    [activityRows, members, podId, personId]);
  const filteredEvents = useMemo(
    () => filterAuditRecords(events || [], members, podId, personId),
    [events, members, podId, personId]);
  const activityGroups = useMemo(
    () => groupAuditActivity(filteredActivityRows, groupByTimezone),
    [filteredActivityRows, groupByTimezone]);

  const summary = useMemo(() => {
    const byMember = new Map();
    for (const e of filteredEvents) {
      if (!byMember.has(e.member_id)) byMember.set(e.member_id, { member_id: e.member_id, member_name: e.member_name, seconds: 0, count: 0, longest: 0 });
      const row = byMember.get(e.member_id);
      row.seconds += e.seconds;
      row.count += 1;
      row.longest = Math.max(row.longest, e.seconds);
    }
    return Array.from(byMember.values()).sort((a, b) => b.seconds - a.seconds);
  }, [filteredEvents]);

  const kindLabel = (kind) => kind === "screen_locked" ? "Screen locked" : kind === "sleep_gap" ? "Sleep / suspended browser" : "Browser closed / offline gap";

  return (
    <div>
      <div style={{ marginBottom: 4 }}>
        <div className="cb-page-title cb-serif">Audit</div>
        <div className="cb-page-sub">Daily start activity plus Clockbook-detected lock, sleep, and offline gaps for people within your permitted scope. Times use each person’s configured time zone.</div>

        <div className="cb-report-audit-filters">
          <div style={{ flex: "0 0 auto" }}>
            <div className="cb-label">Period</div>
            <div className="cb-tabs">
              <button className={`cb-tab ${dateMode === "today" ? "active" : ""}`} onClick={() => setDateMode("today")}>Today</button>
              <button className={`cb-tab ${dateMode === "yesterday" ? "active" : ""}`} onClick={() => setDateMode("yesterday")}>Yesterday</button>
              <button className={`cb-tab ${dateMode === "this_week" ? "active" : ""}`} onClick={() => setDateMode("this_week")}>This week</button>
              <button className={`cb-tab ${dateMode === "last_week" ? "active" : ""}`} onClick={() => setDateMode("last_week")}>Last week</button>
              <button className={`cb-tab ${dateMode === "this_month" ? "active" : ""}`} onClick={() => setDateMode("this_month")}>This month</button>
              <button className={`cb-tab ${dateMode === "last_month" ? "active" : ""}`} onClick={() => setDateMode("last_month")}>Last month</button>
              <button className={`cb-tab ${dateMode === "custom" ? "active" : ""}`} onClick={() => setDateMode("custom")}>Custom</button>
            </div>
          </div>

          {dateMode === "custom" && <div style={{ display: "flex", alignItems: "flex-end", gap: 8, flex: "0 0 auto" }}>
            <div><div className="cb-label">From</div><input className="cb-input" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} style={{ width: 145 }} /></div>
            <span style={{ color: "var(--ink-faint)", paddingBottom: 10 }}>to</span>
            <div><div className="cb-label">To</div><input className="cb-input" type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} style={{ width: 145 }} /></div>
          </div>}

          {podOptions.length > 0 && <label className="cb-report-filter-field">
            <span className="cb-label">Pod</span>
            <select className="cb-select" value={podId} onChange={e => { setPodId(e.target.value); setPersonId(""); }}>
              <option value="">All permitted pods</option>
              {podOptions.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
          </label>}
          <label className="cb-report-filter-field">
            <span className="cb-label">Person</span>
            <select className="cb-select" value={personId} onChange={e => setPersonId(e.target.value)}>
              <option value="">All people</option>
              {[...visibleMembers].sort((a,b) => a.name.localeCompare(b.name)).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>
          <button className="cb-btn cb-btn-sm" onClick={() => load(true)} disabled={isRefreshing} style={{ height: 36, padding: "0 12px", flex: "0 0 auto" }}><RotateCcw size={13} />{isRefreshing ? "Refreshing…" : "Refresh"}</button>
        </div>
      </div>
      <div className="cb-group-head cb-report-activity-head">
        <div className="cb-report-activity-title"><div className="cb-group-title">Daily start activity</div><div className="cb-group-count">{filteredActivityRows.length}</div></div>
        <label className="cb-report-group-selector"><span>Group by</span>
          <select className="cb-select" value={groupByTimezone ? "timezone" : "none"} onChange={e => setGroupByTimezone(e.target.value === "timezone")}>
            <option value="timezone">Time zone</option><option value="none">None</option>
          </select>
        </label>
      </div>
      <div className="cb-hint" style={{ marginBottom: 10 }}>Gross login to shutdown is the full session span. Recorded inactivity is unexplained lock/sleep/offline time inside that span. Net login to shutdown is gross span less that inactivity.</div>
      {activityRows === null ? <TableSkeleton rows={3} /> : filteredActivityRows.length === 0 ? <div className="cb-empty">No login or clock-start activity was recorded in this period.</div> : (
        <div className="cb-table-wrap cb-report-activity-table">
          <table className="cb-table" style={{ minWidth: groupByTimezone ? 1040 : 1200 }}><thead><tr><th>Person</th><th>Date</th>{!groupByTimezone && <th>Time zone</th>}<th className="num">First login</th><th className="num">First clock started</th><th className="num">Laptop turned off</th><th className="num" title="Full span from first login to inferred shutdown.">Gross login to shutdown</th><th className="num" title="Recorded unexplained inactivity inside the login-to-shutdown span.">Inactivity</th><th className="num" title="Gross login-to-shutdown span less recorded unexplained inactivity.">Net login to shutdown</th></tr></thead>
          <tbody>{activityGroups.map(group => <Fragment key={group.key}>
          {groupByTimezone && <tr className="cb-report-zone-row"><td colSpan={8}><div className="cb-report-zone-band"><Clock size={15} /><strong>{group.timezone}</strong><span className="cb-report-zone-count">{group.people} {group.people === 1 ? "person" : "people"}</span></div></td></tr>}
          {group.rows.map((r) => <tr key={`${r.member_id}-${r.date}`}><td>{r.member_name}</td><td>{formatDate(`${r.date}T12:00:00`)}</td>{!groupByTimezone && <td>{r.timezone_name}</td>}<td className="num cb-mono">{r.first_login_at ? new Date(r.first_login_at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", timeZone: r.timezone_name }) : "—"}</td><td className="num cb-mono">{r.first_clock_at ? new Date(r.first_clock_at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", timeZone: r.timezone_name }) : "—"}</td><td className="num cb-mono">{r.laptop_turned_off_at ? new Date(r.laptop_turned_off_at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", timeZone: r.timezone_name }) : "—"}</td><td className="num cb-mono">{r.first_login_to_shutdown_seconds != null ? formatHM(r.first_login_to_shutdown_seconds) : "—"}</td><td className="num cb-mono">{r.inactivity_seconds != null ? formatHM(r.inactivity_seconds) : "—"}</td><td className="num cb-mono" style={{ fontWeight: 700 }}>{r.net_first_login_to_shutdown_seconds != null ? formatHM(r.net_first_login_to_shutdown_seconds) : "—"}</td></tr>)}</Fragment>)}</tbody></table>
        </div>
      )}
      {enabled === false && <div className="cb-notice">Audit recording is currently off. An authorised Admin can turn it on from Settings.</div>}
      {error && <div className="cb-empty">Could not load the audit.</div>}
      {enabled && events === null && <TableSkeleton rows={4} />}
      {enabled && events !== null && (
        <>
          <div className="cb-group-head" style={{ marginTop: 18, justifyContent: "flex-start", gap: 8 }}><div className="cb-group-title">Summary</div><div className="cb-group-count">{summary.length}</div></div>
          {summary.length === 0 ? <div className="cb-empty">No audit events were recorded in this period.</div> : (
            <div className="cb-table-wrap">
              <table className="cb-table" style={{ tableLayout: "fixed", width: "100%" }}><colgroup><col style={{ width: "46%" }} /><col style={{ width: "18%" }} /><col style={{ width: "18%" }} /><col style={{ width: "18%" }} /></colgroup><thead><tr><th>Person</th><th className="num">Total detected</th><th className="num">Periods</th><th className="num">Longest</th></tr></thead>
              <tbody>{summary.map((r) => <tr key={r.member_id}><td>{r.member_name}</td><td className="num cb-mono">{formatHM(r.seconds)}</td><td className="num cb-mono">{r.count}</td><td className="num cb-mono">{formatHM(r.longest)}</td></tr>)}</tbody></table>
            </div>
          )}
          <div className="cb-group-head" style={{ marginTop: 28, justifyContent: "flex-start", gap: 8 }}><div className="cb-group-title">Individual periods</div><div className="cb-group-count">{filteredEvents.length}</div></div>
          {filteredEvents.length > 0 && (
            <div className="cb-table-wrap">
              <table className="cb-table" style={{ tableLayout: "fixed", width: "100%" }}><colgroup><col style={{ width: "16%" }} /><col style={{ width: "17%" }} /><col style={{ width: "18%" }} /><col style={{ width: "21%" }} /><col style={{ width: "8%" }} /><col style={{ width: "10%" }} /><col style={{ width: "10%" }} /></colgroup><thead><tr><th>Person</th><th>Detected as</th><th>Started</th><th>Returned / recovered</th><th className="num">Detected</th><th className="num">Help explained</th><th className="num">Unexplained</th></tr></thead>
              <tbody>{filteredEvents.map((e) => <tr key={e.id}>
                <td>{e.member_name}</td><td>{kindLabel(e.kind)}</td>
                <td>{formatDate(e.started_at)}, {new Date(e.started_at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</td>
                <td>{formatDate(e.ended_at)}, {new Date(e.ended_at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</td>
                <td className="num cb-mono">{formatHM(e.original_seconds ?? e.seconds)}</td>
                <td className="num cb-mono">{formatHM(e.help_seconds || 0)}</td>
                <td className="num cb-mono">{formatHM(e.seconds)}</td>
              </tr>)}</tbody></table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function AuditMultiSelect({ label, options = [], values = [], onChange, allLabel = "All", minWidth = 170, searchable = false }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const wrapRef = useRef(null);

  useEffect(() => {
    function onOutside(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
        setQuery("");
      }
    }
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  const selected = new Set(values);
  const selectedLabels = options.filter((o) => selected.has(o.id)).map((o) => o.label);
  const buttonLabel = selectedLabels.length === 0
    ? allLabel
    : selectedLabels.length === 1
      ? selectedLabels[0]
      : `${selectedLabels.length} selected`;
  const filtered = query.trim()
    ? options.filter((o) => o.label.toLowerCase().includes(query.trim().toLowerCase()))
    : options;

  function toggle(id) {
    if (selected.has(id)) onChange(values.filter((value) => value !== id));
    else onChange([...values, id]);
  }

  return <div ref={wrapRef} style={{ position: "relative", minWidth }}>
    <div className="cb-label">{label}</div>
    <button
      type="button"
      className="cb-input"
      onClick={() => setOpen((value) => !value)}
      aria-expanded={open}
      style={{ width: "100%", height: 36, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, textAlign: "left", cursor: "pointer" }}
    >
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{buttonLabel}</span>
      <ChevronDown size={14} style={{ flex: "0 0 auto", transform: open ? "rotate(180deg)" : "none" }} />
    </button>
    {open && <div style={{ position: "absolute", left: 0, top: "calc(100% + 4px)", zIndex: 40, width: "max(100%, 230px)", maxWidth: 340, background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 9, boxShadow: "0 12px 26px rgba(18,28,45,.14)", padding: 7 }}>
      {searchable && options.length > 6 && <input
        className="cb-input"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={`Search ${label.toLowerCase()}...`}
        autoFocus
        style={{ width: "100%", marginBottom: 6 }}
      />}
      <button type="button" className="cb-btn cb-btn-sm cb-btn-ghost" onClick={() => onChange([])} style={{ width: "100%", justifyContent: "flex-start", marginBottom: 4 }}>
        {allLabel}
      </button>
      <div style={{ maxHeight: 230, overflowY: "auto", overflowX: "hidden" }}>
        {filtered.map((option) => <label key={option.id} style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 34, padding: "6px 7px", borderRadius: 6, cursor: "pointer", fontSize: 12.5 }}>
          <input type="checkbox" checked={selected.has(option.id)} onChange={() => toggle(option.id)} />
          <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{option.label}</span>
        </label>)}
        {filtered.length === 0 && <div className="cb-hint" style={{ padding: "8px 7px" }}>No matches</div>}
      </div>
    </div>}
  </div>;
}

function TimeIntegrityAuditView({ members = [], pods = [], clients = [], canRepairLockedTime = false }) {
  const today = localDateKeyFromDate(new Date());
  const [dateFrom, setDateFrom] = useState(today);
  const [dateTo, setDateTo] = useState(today);
  const [memberIds, setMemberIds] = useState([]);
  const [podIds, setPodIds] = useState([]);
  const [clientIds, setClientIds] = useState([]);
  const [entrySources, setEntrySources] = useState([]);
  const [recordedLocations, setRecordedLocations] = useState([]);
  const [onlyUnreconciled, setOnlyUnreconciled] = useState(false);
  const [editedValues, setEditedValues] = useState([]);
  const [entryTimings, setEntryTimings] = useState([]);
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const requestSeq = useRef(0);
  const integrityTopScrollRef = useRef(null);
  const integrityTableScrollRef = useRef(null);
  const integrityTableRef = useRef(null);
  const integrityScrollSyncRef = useRef(false);
  const [integrityScrollLeft, setIntegrityScrollLeft] = useState(0);
  const [expandedIntegritySegments, setExpandedIntegritySegments] = useState(() => new Set());
  const [showDailyTimerTimeline, setShowDailyTimerTimeline] = useState(false);
  const [expandedDailyTimelineKeys, setExpandedDailyTimelineKeys] = useState(() => new Set());
  const [expandedTrackedDiagnostics, setExpandedTrackedDiagnostics] = useState(() => new Set());
  const [repairStaffId, setRepairStaffId] = useState("");
  const [repairDate, setRepairDate] = useState(today);
  const [repairPreview, setRepairPreview] = useState(null);
  const [repairReason, setRepairReason] = useState("");
  const [repairSelectedIds, setRepairSelectedIds] = useState([]);
  const [repairBusy, setRepairBusy] = useState(false);
  const [repairError, setRepairError] = useState("");
  const [repairSuccess, setRepairSuccess] = useState("");
  async function previewRepair() {
    if (!repairStaffId || !repairDate) return;
    setRepairBusy(true); setRepairPreview(null); setRepairSelectedIds([]); setRepairError(""); setRepairSuccess("");
    try { setRepairPreview(await api.previewLockedTimeReconciliation(repairStaffId, repairDate)); }
    catch (err) { setRepairError(err.message || "Unable to preview screen-lock correction"); }
    finally { setRepairBusy(false); }
  }
  async function applyRepair() {
    if (!repairPreview || repairReason.trim().length < 10 || repairBusy || repairSelectedIds.length === 0) return;
    const chosen = repairPreview.changes.filter(c => repairSelectedIds.includes(c.task_id));
    if (chosen.length !== repairSelectedIds.length) return;
    const seconds = chosen.reduce((total, item) => total + Number(item.deducted_seconds || 0), 0);
    if (!window.confirm(`Correct ${chosen.length} selected task(s), removing ${Math.round(seconds / 60)} minute(s) of locked time? This changes the effective timer segments and retains the originals in correction history.`)) return;
    setRepairBusy(true); setRepairError(""); setRepairSuccess("");
    try {
      const result = await api.applyLockedTimeReconciliation(repairPreview.member_id, repairPreview.work_date, repairPreview.token, repairReason, repairSelectedIds);
      setRepairSuccess(`Corrected ${result.updated_tasks} tasks, excluding ${Math.round(result.deducted_seconds / 60)} minutes of locked time. Correction ID: ${result.correction_id}`);
      setRepairPreview(null); setRepairSelectedIds([]); setRepairReason("");
      load();
    } catch (err) { setRepairError(err.message || "Unable to apply correction. Refresh the preview."); setRepairPreview(null); setRepairSelectedIds([]); }
    finally { setRepairBusy(false); }
  }


  const selectedRepairChanges = (repairPreview?.changes || []).filter(c => repairSelectedIds.includes(c.task_id));
  const selectedRepairSeconds = selectedRepairChanges.reduce((total, c) => total + Number(c.deducted_seconds || 0), 0);
  function toggleRepairSelection(taskId, checked) {
    setRepairSelectedIds(previous => checked ? [...previous.filter(id => id !== taskId), taskId] : previous.filter(id => id !== taskId));
  }

  function toggleIntegritySegments(rowId) {
    setExpandedIntegritySegments((previous) => {
      const next = new Set(previous);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  }

  function toggleTrackedDiagnostic(rowId) {
    setExpandedTrackedDiagnostics((previous) => {
      const next = new Set(previous);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  }

  const visiblePodIds = new Set((members || []).map((m) => m.pod_id).filter(Boolean));
  const visiblePods = (pods || []).filter((p) => visiblePodIds.has(p.id));
  const sourceOptions = ["Automatic", "Recovery", "Raw Manual", "Manual Adjustment"].map((value) => ({ id: value, label: value }));
  const staffOptions = [...members].sort((a,b) => a.name.localeCompare(b.name)).map((m) => ({ id: m.id, label: m.name }));
  const podOptions = [...visiblePods].sort((a,b) => a.name.localeCompare(b.name)).map((p) => ({ id: p.id, label: p.name }));
  const clientOptions = [...clients].sort((a,b) => a.name.localeCompare(b.name)).map((c) => ({ id: c.id, label: c.name }));
  const locationOptions = [...new Set([
    ...(members || []).map((m) => (m.timezone_name || "UTC").trim() || "UTC"),
    ...((data?.rows || []).map((r) => (r.recorded_timezone_name || "UTC").trim() || "UTC")),
    ...recordedLocations,
  ])]
    .sort((a,b) => a.localeCompare(b))
    .map((value) => ({ id: value, label: value.replace(/_/g, " ") }));
  const editedOptions = [{ id: "yes", label: "Edited entries" }, { id: "no", label: "Not edited" }];
  const timingOptions = [{ id: "same_day", label: "Same day" }, { id: "later_day", label: "Later day" }];

  const load = useCallback(async () => {
    if (!dateFrom || !dateTo) return;
    if (dateFrom > dateTo) {
      setError("End date must be on or after start date");
      return;
    }
    const seq = ++requestSeq.current;
    setBusy(true);
    setError("");
    try {
      const result = await api.getTimeIntegrityAudit({
        dateFrom, dateTo, memberIds, podIds, clientIds, entrySources, recordedLocations,
        onlyUnreconciled, editedValues, entryTimings,
      });
      if (seq === requestSeq.current) setData(result);
    } catch (err) {
      if (seq === requestSeq.current) setError(err.message || "Could not load Time Integrity Audit");
    } finally {
      if (seq === requestSeq.current) setBusy(false);
    }
  }, [
    dateFrom, dateTo, memberIds.join("|"), podIds.join("|"), clientIds.join("|"),
    entrySources.join("|"), recordedLocations.join("|"), onlyUnreconciled,
    editedValues.join("|"), entryTimings.join("|"),
  ]);

  useEffect(() => {
    const timer = window.setTimeout(() => { load(); }, 140);
    return () => window.clearTimeout(timer);
  }, [load]);

  function applyRangePreset(kind) {
    const now = new Date();
    const startOfWeek = (date) => {
      const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
      const day = d.getDay();
      d.setDate(d.getDate() - (day === 0 ? 6 : day - 1));
      return d;
    };
    if (kind === "today") {
      const key = localDateKeyFromDate(now); setDateFrom(key); setDateTo(key); return;
    }
    if (kind === "yesterday") {
      const d = new Date(now); d.setDate(d.getDate() - 1);
      const key = localDateKeyFromDate(d); setDateFrom(key); setDateTo(key); return;
    }
    if (kind === "this_week") {
      setDateFrom(localDateKeyFromDate(startOfWeek(now))); setDateTo(localDateKeyFromDate(now)); return;
    }
    if (kind === "last_week") {
      const currentStart = startOfWeek(now);
      const start = new Date(currentStart); start.setDate(start.getDate() - 7);
      const end = new Date(currentStart); end.setDate(end.getDate() - 1);
      setDateFrom(localDateKeyFromDate(start)); setDateTo(localDateKeyFromDate(end));
    }
  }

  function activePreset(kind) {
    const now = new Date();
    const startOfWeek = (date) => {
      const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
      const day = d.getDay(); d.setDate(d.getDate() - (day === 0 ? 6 : day - 1)); return d;
    };
    let from = "", to = "";
    if (kind === "today") from = to = localDateKeyFromDate(now);
    if (kind === "yesterday") { const d = new Date(now); d.setDate(d.getDate() - 1); from = to = localDateKeyFromDate(d); }
    if (kind === "this_week") { from = localDateKeyFromDate(startOfWeek(now)); to = localDateKeyFromDate(now); }
    if (kind === "last_week") {
      const currentStart = startOfWeek(now); const start = new Date(currentStart); start.setDate(start.getDate() - 7); const end = new Date(currentStart); end.setDate(end.getDate() - 1);
      from = localDateKeyFromDate(start); to = localDateKeyFromDate(end);
    }
    return dateFrom === from && dateTo === to;
  }

  const rows = data?.rows || [];
  const dailySegments = data?.daily_segments || [];
  const summary = data?.summary || {};
  const dailySegmentTotals = (() => {
    const grouped = new Map();
    for (const segment of dailySegments) {
      const key = `${segment.member_id}|${segment.work_date}`;
      const previous = grouped.get(key) || { memberId: segment.member_id, staff: segment.staff_member, workDate: segment.work_date, seconds: 0, count: 0 };
      previous.seconds += Math.max(0, Number(segment.seconds || 0));
      previous.count += 1;
      grouped.set(key, previous);
    }
    return [...grouped.values()].sort((a, b) => b.workDate.localeCompare(a.workDate) || a.staff.localeCompare(b.staff));
  })();
  const dailySegmentGroups = (() => {
    const grouped = new Map();
    for (const total of dailySegmentTotals) {
      const previous = grouped.get(total.memberId) || { memberId: total.memberId, staff: total.staff, days: [] };
      previous.days.push(total);
      grouped.set(total.memberId, previous);
    }
    return [...grouped.values()]
      .map((group) => ({ ...group, days: [...group.days].sort((a, b) => b.workDate.localeCompare(a.workDate)) }))
      .sort((a, b) => a.staff.localeCompare(b.staff));
  })();
  const trackedTotalDiagnostics = data?.tracked_total_diagnostics || [];
  const integrityColumnWidths = [150,110,170,190,120,110,145,110,110,95,155,140,140,150,150,150,150,90,110,110,140,180,135];
  const integrityTableWidth = integrityColumnWidths.reduce((total, width) => total + width, 0);
  const integrityHeaders = [
    ["Staff member", false], ["Work date", false], ["Client", false], ["Task", false], ["Entry source", false],
    ["Manual duration", true], ["RecordedAt", false], ["Task started", false], ["Task ended", false], ["Segments", false], ["Selected location", false], ["Net active presence", true], ["Automatically tracked", true],
    ["Recovery already allocated", true], ["Prior manual allocated", true], ["Available unallocated active", true],
    ["Unreconciled manual time", true], ["Later edited?", false], ["Original value", true], ["Current value", true],
    ["Last edited", false], ["Reason / note", false], ["Review status", false],
  ];
  const fmt = (seconds) => formatHM(Math.max(0, Number(seconds || 0)));
  const yesNo = (value) => value ? "Yes" : "No";
  const formatInZone = (value, zone, withDate = true) => {
    if (!value) return "—";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "—";
    try {
      return new Intl.DateTimeFormat(undefined, withDate
        ? { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: zone || "UTC" }
        : { hour: "numeric", minute: "2-digit", timeZone: zone || "UTC" }
      ).format(d);
    } catch (_) {
      return new Intl.DateTimeFormat(undefined, withDate
        ? { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC" }
        : { hour: "numeric", minute: "2-digit", timeZone: "UTC" }
      ).format(d);
    }
  };

  const syncIntegrityHorizontalScroll = useCallback((source) => {
    if (integrityScrollSyncRef.current) return;
    const top = integrityTopScrollRef.current;
    const body = integrityTableScrollRef.current;
    if (!body) return;
    integrityScrollSyncRef.current = true;
    const sourceEl = source === "top" ? top : body;
    const next = sourceEl ? sourceEl.scrollLeft : body.scrollLeft;
    if (top && source !== "top") top.scrollLeft = next;
    if (source !== "body") body.scrollLeft = next;
    setIntegrityScrollLeft(next);
    window.requestAnimationFrame(() => { integrityScrollSyncRef.current = false; });
  }, []);

  return <div>
    <div className="cb-page-head">
      <div>
        <div className="cb-page-title cb-serif">Time Integrity Audit</div>
        <div className="cb-page-sub">Management-only audit of manual time against the system-observed active working timeline at the exact server-recorded entry time. Original snapshots are append-only.</div>
      </div>
    </div>

    {canRepairLockedTime && <div style={{ border: "1px solid var(--line)", background: "var(--paper)", padding: 14, borderRadius: 10, marginBottom: 16 }}>
      <strong>Reconcile locked time</strong> <span className="cb-hint">Super Admin only · this workspace only</span>
      <p className="cb-hint">Preview detected screen-lock overlaps before correcting historical timer segments. Recovered time and tasks exported to Karbon are not adjusted. Original records are retained in an immutable correction history.</p>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end" }}>
        <label>Staff member<br/><select className="cb-input" value={repairStaffId} onChange={e => { setRepairStaffId(e.target.value); setRepairPreview(null); setRepairSelectedIds([]); }}><option value="">Select staff</option>{members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
        <label>Work date<br/><input className="cb-input" type="date" value={repairDate} onChange={e => { setRepairDate(e.target.value); setRepairPreview(null); setRepairSelectedIds([]); }}/></label>
        <button className="cb-btn" type="button" style={{ alignSelf: "flex-end", minHeight: 36, marginBottom: 0 }} disabled={repairBusy || !repairStaffId || !repairDate} onClick={previewRepair}>{repairBusy ? "Working…" : "Preview locked time"}</button>
      </div>
      {repairError && <div role="alert" style={{ color: "#a33", marginTop: 10 }}>{repairError}</div>}
      {repairSuccess && <div role="status" style={{ marginTop: 10 }}>{repairSuccess}</div>}
      {repairPreview && <div style={{ marginTop: 12 }}>
        <div><strong>{repairPreview.member_name}</strong> · {repairPreview.work_date} · {repairPreview.lock_count} recorded lock periods · <strong>{Math.round(repairPreview.total_deducted_seconds / 60)} minutes proposed for removal</strong></div>
        {repairPreview.changes.length > 0 && <>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", marginTop: 10 }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}><input type="checkbox" checked={repairPreview.changes.length > 0 && repairSelectedIds.length === repairPreview.changes.length} onChange={e => setRepairSelectedIds(e.target.checked ? repairPreview.changes.map(c => c.task_id) : [])} disabled={repairBusy}/> Select all</label>
            <button className="cb-btn" type="button" disabled={repairBusy || repairSelectedIds.length === 0} onClick={() => setRepairSelectedIds([])}>Deselect all</button>
            <span className="cb-hint">{selectedRepairChanges.length} of {repairPreview.changes.length} tasks selected · <strong>{Math.round(selectedRepairSeconds / 60)} minutes selected for removal</strong></span>
          </div>
          <div className="cb-table-wrap" style={{ marginTop: 8 }}><table className="cb-table"><thead><tr><th>Select</th><th>Client</th><th>Task</th><th>Recorded status</th><th>Locked time to remove</th></tr></thead><tbody>{repairPreview.changes.map(c => <tr key={c.task_id}><td><input type="checkbox" aria-label={`Select correction for ${c.client_name}: ${c.task_name}`} checked={repairSelectedIds.includes(c.task_id)} disabled={repairBusy} onChange={e => toggleRepairSelection(c.task_id, e.target.checked)}/></td><td>{c.client_name}</td><td>{c.task_name}</td><td>{c.task_status}</td><td>{Math.round(c.deducted_seconds / 60)}m</td></tr>)}</tbody></table></div>
        </>}
        {repairPreview.warnings.map(w => <div className="cb-hint" key={w.task_id} style={{ marginTop: 6 }}>Excluded: {w.task_name}. {w.reason}</div>)}
        {repairPreview.history.length > 0 && <div className="cb-hint" style={{ marginTop: 8 }}>Previous correction(s): {repairPreview.history.map(h => `${h.id}: ${Math.round(h.deducted_seconds / 60)}m (${h.reason})`).join("; ")}</div>}
        {repairPreview.changes.length ? <div style={{ marginTop: 12 }}>
          <label style={{ display: "block" }}>Reason for correction<input className="cb-input" style={{ width: "100%", display: "block", boxSizing: "border-box", marginTop: 4 }} maxLength={1000} placeholder="Explain why these locked periods are being excluded" value={repairReason} onChange={e => setRepairReason(e.target.value)}/></label>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 10 }}>
            <span className="cb-hint">Only selected tasks will be changed; unselected tasks will remain unchanged.</span>
            <button className="cb-btn" type="button" style={{ minHeight: 36, margin: 0 }} disabled={repairBusy || repairReason.trim().length < 10 || repairSelectedIds.length === 0} onClick={applyRepair}>Apply selected corrections ({selectedRepairChanges.length})</button>
          </div>
        </div> : <div className="cb-hint" style={{ marginTop: 8 }}>No eligible locked-time overlaps to correct.</div>}
      </div>}
    </div>}
    <div style={{
      border: "1px solid var(--line)",
      borderRadius: 10,
      background: "var(--paper)",
      padding: 12,
      marginBottom: 16,
    }}>
      <div style={{
        display: "grid",
        gridTemplateColumns: "minmax(310px, 1.15fr) 145px 145px minmax(180px, .85fr) minmax(165px, .8fr) minmax(220px, 1.15fr)",
        gap: 10,
        alignItems: "end",
      }} className="time-integrity-filter-grid time-integrity-filter-grid-primary">
        <div style={{ minWidth: 0 }}>
          <div className="cb-label">Quick range</div>
          <div style={{
            display: "grid",
            gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
            height: 36,
            border: "1px solid var(--line)",
            borderRadius: 8,
            overflow: "hidden",
            background: "var(--paper)",
          }}>
            {[['today','Today'],['yesterday','Yesterday'],['this_week','This week'],['last_week','Last week']].map(([id, label], index) => {
              const selected = activePreset(id);
              return <button
                key={id}
                type="button"
                onClick={() => applyRangePreset(id)}
                aria-pressed={selected}
                style={{
                  height: 34,
                  border: "none",
                  borderLeft: index === 0 ? "none" : "1px solid var(--line)",
                  borderRadius: 0,
                  background: selected ? "var(--ink)" : "transparent",
                  color: selected ? "var(--paper)" : "var(--ink)",
                  fontSize: 12.5,
                  fontWeight: selected ? 700 : 600,
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                  padding: "0 10px",
                }}
              >{label}</button>;
            })}
          </div>
        </div>
        <div style={{ minWidth: 0 }}><div className="cb-label">From</div><input className="cb-input" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} style={{ width: "100%", height: 36 }} /></div>
        <div style={{ minWidth: 0 }}><div className="cb-label">To</div><input className="cb-input" type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} style={{ width: "100%", height: 36 }} /></div>
        <AuditMultiSelect label="Staff" options={staffOptions} values={memberIds} onChange={setMemberIds} allLabel="All staff" minWidth={0} searchable />
        <AuditMultiSelect label="Pod" options={podOptions} values={podIds} onChange={setPodIds} allLabel="All permitted pods" minWidth={0} />
        <AuditMultiSelect label="Client" options={clientOptions} values={clientIds} onChange={setClientIds} allLabel="All clients" minWidth={0} searchable />
      </div>

      <div style={{
        display: "grid",
        gridTemplateColumns: "minmax(175px, .9fr) minmax(185px, 1fr) minmax(145px, .75fr) minmax(190px, 1fr) 132px 104px minmax(170px, .78fr)",
        gap: 10,
        alignItems: "end",
        marginTop: 10,
      }} className="time-integrity-filter-grid time-integrity-filter-grid-secondary">
        <AuditMultiSelect label="Entry source" options={sourceOptions} values={entrySources} onChange={setEntrySources} allLabel="All sources" minWidth={0} />
        <AuditMultiSelect label="Selected location" options={locationOptions} values={recordedLocations} onChange={setRecordedLocations} allLabel="All locations" minWidth={0} searchable />
        <AuditMultiSelect label="Edited" options={editedOptions} values={editedValues} onChange={setEditedValues} allLabel="All" minWidth={0} />
        <AuditMultiSelect label="Recorded timing" options={timingOptions} values={entryTimings} onChange={setEntryTimings} allLabel="Same day + later day" minWidth={0} />
        <label style={{ display: "flex", alignItems: "center", gap: 7, height: 36, fontSize: 12.5, whiteSpace: "nowrap", padding: "0 2px", minWidth: 0 }}><input type="checkbox" checked={onlyUnreconciled} onChange={(e) => setOnlyUnreconciled(e.target.checked)} />Only unreconciled</label>
        <button className="cb-btn cb-btn-sm" onClick={load} disabled={busy} aria-busy={busy} style={{ height: 36, width: 104, minWidth: 104, justifyContent: "center", whiteSpace: "nowrap" }}><RotateCcw size={13} />Refresh</button>
        <div className="cb-hint" style={{ minHeight: 36, display: "flex", alignItems: "center", lineHeight: 1.25, minWidth: 0 }}>Filters update automatically</div>
      </div>
    </div>

    {error && <div className="cb-error" style={{ marginBottom: 14 }}>{error}</div>}
    {!error && data && <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12, marginBottom: 18 }}>
        {[
          ["Total manual time", fmt(summary.total_manual_seconds)],
          ["Total unreconciled manual time", fmt(summary.total_unreconciled_manual_seconds)],
          ["Flagged entries", summary.flagged_entries || 0],
          ["Later-edited entries", summary.later_edited_entries || 0],
          ["Average delay WorkDate → RecordedAt", `${Number(summary.average_delay_days || 0).toFixed(2)} days`],
          ["Staff with repeated unreconciled time", summary.repeated_unreconciled_staff || 0],
        ].map(([label, value]) => <div key={label} style={{ border: "1px solid var(--line)", borderRadius: 10, background: "var(--paper)", padding: "13px 15px" }}><div className="cb-hint">{label}</div><div style={{ fontSize: 22, fontWeight: 750, marginTop: 4 }}>{value}</div>{label.startsWith("Staff with") && (summary.repeated_unreconciled_staff_names || []).length > 0 && <div className="cb-hint" style={{ marginTop: 4 }}>{summary.repeated_unreconciled_staff_names.join(", ")}</div>}</div>)}
      </div>

      {trackedTotalDiagnostics.length > 0 && <div style={{ marginBottom: 18, border: "1px solid var(--line)", borderRadius: 10, overflow: "hidden", background: "var(--paper)" }}>
        <div style={{ padding: "12px 14px", borderBottom: "1px solid var(--line)", background: "var(--paper-soft)" }}>
          <div style={{ fontWeight: 750 }}>Tracked total mismatch evidence</div>
          <div className="cb-hint" style={{ marginTop: 3 }}>Captured only when the browser task/segment snapshot differs from the authoritative server snapshot by at least 30 seconds. Expand a row to see exactly which tasks or segments differed.</div>
        </div>
        <div className="cb-table-wrap" style={{ overflowX: "auto" }}>
          <table className="cb-table" style={{ width: "100%", minWidth: 880 }}>
            <thead><tr><th>Staff member</th><th>Work date</th><th>Captured</th><th className="num">Browser snapshot</th><th className="num">Server snapshot</th><th className="num">Difference</th><th>Evidence</th></tr></thead>
            <tbody>{trackedTotalDiagnostics.map((d) => {
              const expanded = expandedTrackedDiagnostics.has(d.id);
              const taskDiffs = Array.isArray(d.task_differences) ? d.task_differences : [];
              return <Fragment key={d.id}>
                <tr>
                  <td>{d.staff_member}</td>
                  <td>{d.work_date}</td>
                  <td>{formatInZone(d.captured_at, d.timezone_name, true)}</td>
                  <td className="num cb-mono">{fmt(d.browser_total_seconds)}</td>
                  <td className="num cb-mono">{fmt(d.server_total_seconds)}</td>
                  <td className="num cb-mono" style={{ fontWeight: 800 }}>{Number(d.difference_seconds || 0) >= 0 ? "+" : "−"}{fmt(Math.abs(Number(d.difference_seconds || 0)))}</td>
                  <td>{taskDiffs.length > 0 ? <button type="button" className="cb-btn cb-btn-sm cb-btn-ghost" onClick={() => toggleTrackedDiagnostic(d.id)} style={{ padding: "4px 7px", whiteSpace: "nowrap" }}>
                    {taskDiffs.length} {taskDiffs.length === 1 ? "task differs" : "tasks differ"}{expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  </button> : "No task-level difference saved"}</td>
                </tr>
                {expanded && taskDiffs.length > 0 && <tr><td colSpan={7} style={{ padding: "0 14px 14px", background: "var(--paper-soft)" }}>
                  <div style={{ border: "1px solid var(--line)", borderRadius: 8, overflow: "hidden", background: "var(--paper)" }}>
                    <table className="cb-table" style={{ width: "100%", minWidth: 940 }}>
                      <thead><tr><th>Client</th><th>Task</th><th className="num">Browser</th><th className="num">Server</th><th className="num">Difference</th><th>Segment evidence</th></tr></thead>
                      <tbody>{taskDiffs.map((task) => {
                        const segmentDiffs = Array.isArray(task.segment_differences) ? task.segment_differences : [];
                        return <tr key={`${d.id}-${task.task_id}`}>
                          <td>{task.client_name || "—"}</td>
                          <td>{task.task_name || task.task_id}</td>
                          <td className="num cb-mono">{fmt(task.browser_seconds)}</td>
                          <td className="num cb-mono">{fmt(task.server_seconds)}</td>
                          <td className="num cb-mono">{Number(task.difference_seconds || 0) >= 0 ? "+" : "−"}{fmt(Math.abs(Number(task.difference_seconds || 0)))}</td>
                          <td style={{ whiteSpace: "normal" }}>{segmentDiffs.length === 0 ? "Task total differed, but no individual segment boundary difference was found." : segmentDiffs.map((seg, idx) => {
                            const label = seg.issue === "missing_in_browser" ? "Missing in browser" : seg.issue === "browser_only" ? "Browser only" : "Different end/duration";
                            return <div key={`${task.task_id}-${seg.segment_index}-${idx}`} style={{ marginBottom: idx === segmentDiffs.length - 1 ? 0 : 6 }}>
                              <strong>{label}</strong> · segment #{seg.segment_index} · {formatInZone(seg.started_at, d.timezone_name, false)} → {seg.ended_at ? formatInZone(seg.ended_at, d.timezone_name, false) : "open"} · server {fmt(seg.seconds)}
                              {seg.browser_seconds != null ? <> · browser {fmt(seg.browser_seconds)}</> : null}
                            </div>;
                          })}</td>
                        </tr>;
                      })}</tbody>
                    </table>
                  </div>
                </td></tr>}
              </Fragment>;
            })}</tbody>
          </table>
        </div>
      </div>}

      <div style={{ border: "1px solid var(--line)", borderRadius: 10, background: "var(--paper)", marginBottom: 16, overflow: "hidden" }}>
        <button type="button" className="cb-btn cb-btn-ghost" onClick={() => setShowDailyTimerTimeline((value) => !value)} style={{ width: "100%", justifyContent: "space-between", borderRadius: 0, padding: "10px 12px" }}>
          <span><strong>Tracked-time timeline</strong> <span className="cb-hint">{dailySegments.length} exact segment{dailySegments.length === 1 ? "" : "s"}</span></span>
          {showDailyTimerTimeline ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
        {showDailyTimerTimeline && <div style={{ borderTop: "1px solid var(--line)" }}>
          {dailySegmentGroups.length === 0 ? <div className="cb-empty">No timer segments match the selected date, person, pod and client filters.</div> : <div style={{ padding: 12, display: "grid", gap: 10 }}>
            {dailySegmentGroups.map((group) => <div key={group.memberId} style={{ border: "1px solid var(--line)", borderRadius: 9, overflow: "hidden", background: "var(--paper)" }}>
              <div style={{ padding: "9px 11px", background: "var(--paper-soft)", borderBottom: "1px solid var(--line)", fontWeight: 750 }}>{group.staff}</div>
              <div>
                {group.days.map((total, dayIndex) => {
                  const key = `${total.memberId}|${total.workDate}`;
                  const expanded = expandedDailyTimelineKeys.has(key);
                  const daySegments = expanded ? dailySegments.filter((segment) => segment.member_id === total.memberId && segment.work_date === total.workDate) : [];
                  return <Fragment key={key}>
                    <button type="button" onClick={() => setExpandedDailyTimelineKeys((previous) => { const next = new Set(previous); if (next.has(key)) next.delete(key); else next.add(key); return next; })} style={{ width: "100%", display: "grid", gridTemplateColumns: "minmax(120px,1fr) 110px 110px 28px", gap: 10, alignItems: "center", padding: "8px 11px", border: 0, borderBottom: dayIndex < group.days.length - 1 || expanded ? "1px solid var(--line)" : 0, background: "var(--paper)", color: "var(--ink)", cursor: "pointer", textAlign: "left" }}>
                      <span style={{ fontWeight: 650 }}>{total.workDate}</span>
                      <span className="cb-mono" style={{ textAlign: "right" }}>{fmt(total.seconds)}</span>
                      <span className="cb-hint" style={{ textAlign: "right" }}>{total.count} segment{total.count === 1 ? "" : "s"}</span>
                      <span style={{ display: "flex", justifyContent: "flex-end" }}>{expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</span>
                    </button>
                    {expanded && <div className="cb-table-wrap" style={{ border: 0, borderRadius: 0, background: "var(--paper-soft)" }}>
                      <table className="cb-table" style={{ minWidth: 980 }}>
                        <thead><tr><th>Client</th><th>Task</th><th>Segment</th><th>Started</th><th>Ended</th><th className="num">Duration</th><th>Source</th><th>Status</th></tr></thead>
                        <tbody>{daySegments.map((segment) => {
                          const member = members.find((m) => m.id === segment.member_id);
                          const zone = member?.timezone_name || "UTC";
                          return <tr key={`${segment.member_id}-${segment.task_id}-${segment.segment_index}-${segment.started_at}`}>
                            <td>{segment.client || "—"}</td><td>{segment.task || "—"}</td><td>#{segment.segment_index}</td>
                            <td>{formatInZone(segment.started_at, zone, true)}</td><td>{formatInZone(segment.ended_at, zone, true)}</td>
                            <td className="num cb-mono">{fmt(segment.seconds)}</td><td>{segment.source === "forgotten_time_recovery" ? "Recovered time" : "Timer"}</td><td>{segment.task_status || "—"}</td>
                          </tr>;
                        })}</tbody>
                      </table>
                    </div>}
                  </Fragment>;
                })}
              </div>
            </div>)}
          </div>}
        </div>}
      </div>

      {rows.length === 0 ? <div className="cb-empty">No Time Integrity Audit entries match these filters. Entries are captured prospectively from this feature onward.</div> : <>
        <div style={{ position: "relative", maxWidth: "100%" }}>
          <div style={{
            position: "sticky", top: 0, zIndex: 120, maxWidth: "100%", overflow: "hidden",
            background: "var(--surface)", border: "1px solid var(--line)", borderRadius: "8px 8px 0 0",
            boxShadow: "0 2px 7px rgba(24, 38, 30, 0.10)",
          }}>
            <div style={{ overflow: "hidden", background: "var(--paper)" }}>
              <table className="cb-table" style={{ width: integrityTableWidth, minWidth: integrityTableWidth, tableLayout: "fixed", margin: 0, background: "var(--paper)", transform: `translateX(-${integrityScrollLeft}px)` }}>
                <colgroup>{integrityColumnWidths.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
                <thead><tr>
                  {integrityHeaders.map(([label, numeric]) => <th key={label} className={numeric ? "num" : undefined} style={{ whiteSpace: "normal", lineHeight: 1.2, verticalAlign: "bottom" }}>{label}</th>)}
                </tr></thead>
              </table>
            </div>
            <div
              ref={integrityTopScrollRef}
              onScroll={() => syncIntegrityHorizontalScroll("top")}
              aria-label="Time Integrity horizontal scroll"
              style={{ overflowX: "auto", overflowY: "hidden", maxWidth: "100%", height: 18, background: "var(--paper)", borderTop: "1px solid var(--line)" }}
            >
              <div style={{ width: integrityTableWidth, height: 1 }} />
            </div>
          </div>
        <div ref={integrityTableScrollRef} onScroll={() => syncIntegrityHorizontalScroll("body")} className="cb-table-wrap" style={{ overflowX: "auto", maxWidth: "100%", borderTop: 0, borderRadius: "0 0 8px 8px" }}>
        <table ref={integrityTableRef} className="cb-table" style={{ width: integrityTableWidth, minWidth: integrityTableWidth, tableLayout: "fixed" }}>
          <colgroup>{integrityColumnWidths.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
          <tbody>{rows.map((r) => {
            const segments = Array.isArray(r.timer_segments) ? r.timer_segments : [];
            const expanded = expandedIntegritySegments.has(r.id);
            return <Fragment key={r.id}>
              <tr style={Number(r.unreconciled_manual_seconds || 0) > 0 ? { background: "#fff8e8" } : undefined}>
                <td>{r.staff_member}</td>
                <td>{r.work_date}<div className="cb-hint">{r.entry_timing}</div></td>
                <td>{r.client || "—"}</td>
                <td>{r.task || "—"}</td>
                <td>{r.entry_source}</td>
                <td className="num cb-mono">{fmt(r.manual_duration_seconds)}</td>
                <td>{formatInZone(r.recorded_at, r.recorded_timezone_name, true)}</td>
                <td>{r.task_started_at ? formatInZone(r.task_started_at, r.recorded_timezone_name, false) : "—"}</td>
                <td>{r.task_ended_at ? formatInZone(r.task_ended_at, r.recorded_timezone_name, false) : "—"}</td>
                <td>
                  {segments.length > 0 ? <button
                    type="button"
                    className="cb-btn cb-btn-sm cb-btn-ghost"
                    onClick={() => toggleIntegritySegments(r.id)}
                    aria-expanded={expanded}
                    title={expanded ? "Hide exact timer segments" : "Show exact timer segments"}
                    style={{ padding: "4px 7px", whiteSpace: "nowrap" }}
                  >
                    {segments.length} {segments.length === 1 ? "segment" : "segments"}
                    {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  </button> : "—"}
                </td>
                <td style={{ whiteSpace: "normal", overflowWrap: "anywhere" }}>{(r.recorded_timezone_name || "UTC").replace(/_/g, " ")}</td>
                <td className="num cb-mono">{fmt(r.net_active_presence_seconds)}</td>
                <td className="num cb-mono">{fmt(r.automatically_tracked_seconds)}</td>
                <td className="num cb-mono">{fmt(r.recovered_allocated_seconds)}</td>
                <td className="num cb-mono">{fmt(r.prior_manual_allocated_seconds)}</td>
                <td className="num cb-mono">{fmt(r.available_unallocated_active_seconds)}</td>
                <td className="num cb-mono" style={{ fontWeight: Number(r.unreconciled_manual_seconds || 0) > 0 ? 800 : 500 }}>{fmt(r.unreconciled_manual_seconds)}</td>
                <td>{yesNo(r.later_edited)}</td>
                <td className="num cb-mono">{fmt(r.original_value_seconds)}</td>
                <td className="num cb-mono">{fmt(r.current_value_seconds)}</td>
                <td>{r.last_edited_at ? formatInZone(r.last_edited_at, r.recorded_timezone_name, true) : "—"}</td>
                <td style={{ whiteSpace: "normal", overflowWrap: "anywhere" }}>{r.reason_note || "—"}</td>
                <td>{r.review_status}</td>
              </tr>
              {expanded && segments.length > 0 && <tr>
                <td colSpan={integrityHeaders.length} style={{ padding: "0 14px 12px 14px", background: "var(--paper-soft)" }}>
                  <div style={{ border: "1px solid var(--line)", borderRadius: 8, background: "var(--paper)", overflow: "hidden" }}>
                    <div style={{ padding: "8px 10px", fontSize: 12, fontWeight: 700, borderBottom: "1px solid var(--line)" }}>Exact timer segments for this task on {r.work_date}</div>
                    <table className="cb-table" style={{ width: "100%", minWidth: 0, tableLayout: "fixed" }}>
                      <thead><tr><th style={{ width: 72 }}>Segment</th><th>Started</th><th>Ended</th><th className="num">Duration</th><th>Source</th></tr></thead>
                      <tbody>{segments.map((segment) => <tr key={`${r.id}-${segment.segment_index}`}>
                        <td>#{segment.segment_index}</td>
                        <td>{formatInZone(segment.started_at, r.recorded_timezone_name, true)}</td>
                        <td>{formatInZone(segment.ended_at, r.recorded_timezone_name, true)}{segment.clipped_to_recorded_at ? <div className="cb-hint">Clipped to this audit snapshot</div> : null}</td>
                        <td className="num cb-mono">{fmt(segment.seconds)}</td>
                        <td>{segment.source === "forgotten_time_recovery" ? "Recovered time" : "Timer"}</td>
                      </tr>)}</tbody>
                    </table>
                  </div>
                </td>
              </tr>}
            </Fragment>;
          })}</tbody>
        </table>
      </div>
        </div>
      </>}
    </>}
    {!error && data === null && <TableSkeleton rows={5} />}
  </div>;
}

function ConnectionDiagnosticsView() {
  const localDate = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const rangeFor = (preset) => {
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    const start = new Date(today);
    const end = new Date(today);
    if (preset === "yesterday") {
      start.setDate(start.getDate() - 1);
      end.setDate(end.getDate() - 1);
    } else if (preset === "this_week" || preset === "last_week") {
      start.setDate(start.getDate() - ((start.getDay() + 6) % 7) - (preset === "last_week" ? 7 : 0));
      if (preset === "last_week") {
        end.setTime(start.getTime());
        end.setDate(end.getDate() + 6);
      }
    }
    return [localDate(start), localDate(end)];
  };
  const [range, setRange] = useState("today");
  const [from, setFrom] = useState(() => rangeFor("today")[0]);
  const [to, setTo] = useState(() => rangeFor("today")[1]);
  const applyRange = (preset) => {
    const [start, end] = rangeFor(preset);
    setRange(preset);
    setFrom(start);
    setTo(end);
  };
  const [person, setPerson] = useState("");
  const [kind, setKind] = useState("");
  const [result, setResult] = useState({ events: [], members: [] });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError("");
    api.getConnectionDiagnostics(from, to, person).then((rows) => {
      if (!cancelled) setResult(rows);
    }).catch((err) => { if (!cancelled) setError(err.message || "Unable to load diagnostics"); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [from, to, person]);
  const rows = (result.events || []).filter(e => !kind || e.event_type === kind);
  const counts = { logins: rows.filter(e => e.event_type === "login_success").length,
    logouts: rows.filter(e => e.event_type === "manual_logout").length,
    gaps: rows.filter(e => e.event_type === "connection_resumed").length,
    permissions: rows.filter(e => e.event_type === "permission_changed").length };
  const labels = { login_success: "Login successful", manual_logout: "Manual logout",
    connection_resumed: "Connection resumed after a gap", permission_changed: "Permission change detected",
    permission_observed: "Permission status observed", idle_detector_status: "Idle Detection status",
    page_restored: "Page restored", away_recorded: "Away period recorded" };
  return <div>
    <div className="cb-page-title cb-serif">Connection &amp; Detection Diagnostics</div>
    <p className="cb-hint">Technical events only. Connection gaps have unknown causes; they do not prove browser closure, cookie clearing or deliberate action. No new employee notifications are sent.</p>
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }} aria-label="Quick date range">
      {[["today", "Today"], ["yesterday", "Yesterday"], ["this_week", "This week"], ["last_week", "Last week"]].map(([value, label]) => (
        <button key={value} type="button" className={`cb-btn cb-btn-sm ${range === value ? "cb-btn-primary" : ""}`}
          aria-pressed={range === value} onClick={() => applyRange(value)}>{label}</button>
      ))}
    </div>
    <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
      <label className="cb-hint">From <input className="cb-input" type="date" value={from} onChange={e => { setFrom(e.target.value); setRange("custom"); }} /></label>
      <label className="cb-hint">To <input className="cb-input" type="date" value={to} onChange={e => { setTo(e.target.value); setRange("custom"); }} /></label>
      <label className="cb-hint">Employee <select className="cb-input" value={person} onChange={e => setPerson(e.target.value)}>
        <option value="">All permitted employees</option>{(result.members || []).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select></label>
      <label className="cb-hint">Event type <select className="cb-input" value={kind} onChange={e => setKind(e.target.value)}>
        <option value="">All events</option>{Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
    </div>
    {error && <div className="cb-hint" role="alert">{error}</div>}
    <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginBottom: 18 }}>
      {[["Logins", counts.logins], ["Manual logouts", counts.logouts], ["Reconnection gaps", counts.gaps], ["Permission changes", counts.permissions]].map(([label, value]) =>
        <div className="cb-tmpl-card" key={label} style={{ padding: 14, flex: "1 1 145px" }}><div className="cb-hint">{label}</div><strong style={{ fontSize: 24 }}>{value}</strong></div>)}
    </div>
    {loading ? <div className="cb-hint">Loading events...</div> :
      <div style={{ overflowX: "auto" }}><table className="cb-table"><thead><tr><th>Time</th><th>Employee</th><th>Event</th><th>Details</th></tr></thead><tbody>
        {rows.map(e => <tr key={e.id}><td style={{ whiteSpace: "nowrap" }}>{new Date(e.created_at).toLocaleString()}</td>
          <td>{e.member_name}</td><td>{labels[e.event_type] || e.event_type}</td>
          <td>{e.event_type === "connection_resumed" ? `Gap of approximately ${Math.round((e.details?.gap_seconds || 0) / 60)} min, cause unknown`
            : e.event_type === "away_recorded" ? `${e.details?.kind || "Away"}, ${Math.round((e.details?.seconds || 0) / 60)} min`
            : Object.entries(e.details || {}).filter(([k]) => k !== "source").map(([k,v]) => `${k}: ${v}`).join(", ") || "Recorded"}</td></tr>)}
        {!rows.length && <tr><td colSpan={4}>No recorded diagnostic events in this period.</td></tr>}
      </tbody></table></div>}
  </div>;
}

function ReportGroupNavigation({ available, value, onChange }) {
  const groups = groupReportModes(available);
  const [open, setOpen] = useState("");
  const rootRef = useRef(null);
  const triggerRefs = useRef({});
  useEffect(() => {
    const dismiss = event => {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen("");
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);
  const icons = { people: Users, audit: ShieldCheck, performance: BarChart3 };
  return <nav className="cb-report-group-nav" aria-label="Reports view" ref={rootRef}
    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(""); }}
    onKeyDown={e => { if (e.key === "Escape" && open) { e.preventDefault(); triggerRefs.current[open]?.focus(); setOpen(""); } }}>
    {groups.map(group => {
      const active = group.items.some(item => item.value === value);
      const expanded = open === group.id;
      const Icon = icons[group.id];
      return <div className="cb-report-group" key={group.id}>
        <button ref={node => { triggerRefs.current[group.id] = node; }} type="button" className={`cb-report-group-button${active ? " active" : ""}`}
          aria-expanded={expanded} onClick={() => setOpen(expanded ? "" : group.id)}>
          <Icon size={15} aria-hidden="true" /><span>{group.label}</span><ChevronDown size={14} aria-hidden="true" />
        </button>
        {expanded && <div className="cb-report-group-menu" aria-label={group.label}>
          {group.items.map(item => <button type="button" key={item.value}
            className={`cb-report-group-option${item.value === value ? " active" : ""}`}
            aria-current={item.value === value ? "page" : undefined}
            onClick={() => { onChange(item.value); setOpen(""); triggerRefs.current[group.id]?.focus(); }}>
            <span>{item.label}</span>{item.value === value && <Check size={14} aria-hidden="true" />}
          </button>)}
        </div>}
      </div>;
    })}
  </nav>;
}

function SuperAdminReportsView({ members, pods = [], clients = [], realIsSuperAdmin = false, demoAdmin = false, allowedModes = ["help", "overrides", "inactivity", "integrity"] }) {
  const available = [
    { value: "help", label: "Help activity" },
    { value: "overrides", label: "Manual overrides" },
    { value: "inactivity", label: "Audit" },
    { value: "integrity", label: "Time Integrity Audit" },
    { value: "workload", label: "Client Workload & Efficiency" },
    { value: "diagnostics", label: "Connection & Detection Diagnostics" },
    { value: "activity-trends", label: "Activity & Time Trends" },
  ].filter((item) => allowedModes.includes(item.value));
  const [mode, setMode] = useState(available[0]?.value || "");
  useEffect(() => {
    if (!available.some((item) => item.value === mode)) setMode(available[0]?.value || "");
  }, [allowedModes.join("|"), mode]);
  if (!available.length || !available.some(item => item.value === mode)) return null;
  return (
    <div>
      {available.length > 1 && <div style={{ marginBottom: 16 }}>
        <ReportGroupNavigation available={available} value={mode} onChange={next => { if (available.some(item => item.value === next)) setMode(next); }} />
      </div>}
      {mode === "help" ? <HelpReportView /> : mode === "overrides" ? <ManualOverridesReportView /> : mode === "inactivity" ? <InactivityAuditView members={members} pods={pods} /> : mode === "integrity" ? <TimeIntegrityAuditView members={members} pods={pods} clients={clients} canRepairLockedTime={realIsSuperAdmin} /> : mode === "workload" ? <ClientWorkloadReportView pods={pods} /> : mode === "activity-trends" && allowedModes.includes(mode) ? <ActivityTimeTrends key={String(demoAdmin)} pods={pods} demoAdmin={demoAdmin} /> : <ConnectionDiagnosticsView />}
    </div>
  );
}

function SleepAlertModal({ alert, members, currentUser, onDismiss, onResume, onHelp, recoveryPending = false }) {
  const [busy, setBusy] = useState(false);
  const canClassifyColleagueHelp = (currentUser?.work_arrangement || "office") === "office";
  const [mode, setMode] = useState("main"); // "main" | "helped" | "received"
  // The away interval ends when ClockBook detects the return/unlock. Keep that duration fixed
  // while the person decides how to classify it; time spent resolving this prompt is active
  // again and must not be added to the earlier away period.
  const frozenGapMs = Math.max(0, Number(alert.gapMs) || 0);

  if (mode === "helped" || mode === "received") {
    return (
      <ColleaguePickerModal
        title={mode === "helped" ? "Who did you help?" : "Who helped you?"}
        members={members}
        currentUser={currentUser}
        initialSeconds={frozenGapMs / 1000}
        onClose={() => setMode("main")}
        onConfirm={(colleagueId, seconds, isAdjusted, context) => onHelp(mode, colleagueId, seconds, isAdjusted, context)}
      />
    );
  }

  return (
    <div className="cb-overlay">
      <div className="cb-modal">
        <div className="cb-modal-head">
          <div className="cb-modal-title">Time away from ClockBook</div>
        </div>
        <div className="cb-modal-body">
          <div style={{ lineHeight: 1.5 }}>
            This computer looks like it {alert.causePhrase || "was locked or asleep"} for about{" "}
            <strong style={{ whiteSpace: "nowrap" }}>{niceDuration(frozenGapMs)}</strong>.
            {alert.task ? (
              <> The timer for <strong>{alert.task.client_name}: {alert.task.name}</strong> was paused when the away period started, so this time was not added to that task.</>
            ) : (
              <> No task timer was running when the away period started.</>
            )}
          </div>
          <div className="cb-hint" style={{ marginTop: 10 }}>
            {canClassifyColleagueHelp
              ? "If this time was spent helping a colleague or receiving help, you can record it below. Otherwise choose Ignore and nothing will be logged."
              : "Choose Ignore to clear this time-away check. Nothing will be logged."}
          </div>
        </div>
        <div className="cb-modal-foot" style={{ flexWrap: "wrap" }}>
          <button className="cb-btn cb-btn-ghost" disabled={busy} onClick={onDismiss}>Ignore</button>
          {canClassifyColleagueHelp && <button className="cb-btn" disabled={busy} onClick={() => setMode("received")}>I received help</button>}
          {canClassifyColleagueHelp && <button className="cb-btn" disabled={busy} onClick={() => setMode("helped")}>I helped someone</button>}
          {alert.task && (
            <button className="cb-btn cb-btn-primary" disabled={busy || recoveryPending} title={recoveryPending ? "Resolve the forgotten-time recovery before resuming" : undefined} onClick={async () => { setBusy(true); await onResume(); }}>
              Resume timer
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function InitialTimezoneModal({ currentUser, onConfirm }) {
  const browserZone = (() => {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (_) { return ""; }
  })();
  const timezoneOptions = useMemo(() => {
    let zones = [];
    try { zones = Intl.supportedValuesOf ? Intl.supportedValuesOf("timeZone") : []; } catch (_) {}
    if (!zones.length) zones = ["Asia/Colombo", "Europe/Dublin", "Europe/London", "America/New_York", "America/Toronto", "America/Vancouver", "Australia/Sydney", "Asia/Dubai"];
    if (browserZone && !zones.includes(browserZone)) zones = [browserZone, ...zones];
    return zones.map((z) => ({ id: z, name: z.replace(/_/g, " ") }));
  }, [browserZone]);
  const [timezoneName, setTimezoneName] = useState(browserZone);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  return (
    <div className="cb-center-screen">
      <div className="cb-welcome" style={{ maxWidth: 520 }}>
        <div className="cb-welcome-title cb-serif">Confirm your time zone</div>
        <div className="cb-welcome-sub" style={{ marginBottom: 16 }}>
          ClockBook uses your time zone to display personalised greetings and daily experiences at the correct local time. Please confirm your time zone to continue. An Admin can update it later if needed.
        </div>
        <div className="cb-field" style={{ textAlign: "left" }}>
          <label className="cb-label">Time zone</label>
          <SearchableSelect
            options={timezoneOptions}
            value={timezoneName}
            onChange={setTimezoneName}
            placeholder="Select your time zone..."
            getLabel={(z) => z.name}
            viewportAware
          />
        </div>
        {error && <div className="cb-error" style={{ marginTop: 10, textAlign: "left" }}>{error}</div>}
        <button
          className="cb-btn cb-btn-primary"
          style={{ width: "100%", justifyContent: "center", marginTop: 14 }}
          disabled={!timezoneName || busy}
          onClick={async () => {
            setBusy(true); setError("");
            try { await onConfirm(timezoneName); }
            catch (err) { setError(err.message || "Could not save your time zone"); setBusy(false); }
          }}
        >
          {busy ? "Saving..." : "Confirm time zone"}
        </button>
      </div>
    </div>
  );
}

// Remove genuinely tracked intervals from an unsubmitted recovery proposal. This does
// not alter tracked segments or weaken backend overlap/away validation.
function eligibleRecoverySlices(rawWindows, tasks, memberId, clockOffsetMs) {
  if (!Array.isArray(rawWindows) || !rawWindows.length) return null;
  const occupied = (tasks || []).filter(t => t.owner_id === memberId).flatMap(t =>
    (t.segments || []).filter(seg => seg?.start).map(seg => [
      Date.parse(seg.start) - clockOffsetMs,
      seg.end ? Date.parse(seg.end) - clockOffsetMs : Date.now(),
    ])
  ).filter(([a,b]) => Number.isFinite(a) && Number.isFinite(b) && b > a);
  const result = [];
  for (const w of rawWindows) {
    let slices = [{ start: Number(w.start), end: Number(w.end) }];
    for (const [a,b] of occupied) {
      slices = slices.flatMap(({start,end}) => {
        if (b <= start || a >= end) return [{start,end}];
        return [{start, end: Math.min(a,end)}, {start: Math.max(b,start), end}].filter(x => x.end > x.start);
      });
    }
    result.push(...slices);
  }
  return result.filter(w => w.end > w.start).sort((a,b) => a.start - b.start);
}

function QuickMeetingModal({ members, currentUser, clients, calendarConnected, onClose, onCreate, onReconnectCalendar }) {
  const [summary, setSummary] = useState("");
  const [selectedIds, setSelectedIds] = useState([]);
  const [externalGuests, setExternalGuests] = useState("");
  const [clientId, setClientId] = useState("");
  const [duration, setDuration] = useState("30");
  const [userSearch, setUserSearch] = useState("");
  const [localNow, setLocalNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setLocalNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  // One stable key for this modal attempt. If a slow response/retry causes the same
  // Create action to reach the backend twice, both requests refer to the same meeting.
  const requestIdRef = useRef(
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `qm-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
  const options = members.filter((m) => m.id !== currentUser.id && (currentUser.role !== "admin" || !currentUser.pod_id || m.pod_id === currentUser.pod_id));
  const matchingMembers = options.filter(m => `${m.name || ""} ${m.email || ""}`.toLowerCase().includes(userSearch.toLowerCase().trim()));
  const selectedMembers = options.filter(m => selectedIds.includes(m.id));
  function inviteeLocalTime(member) {
    const zone = member.timezone_name || Intl.DateTimeFormat().resolvedOptions().timeZone;
    try {
      return new Intl.DateTimeFormat(undefined, { timeZone: zone, weekday: "short", hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(localNow);
    } catch (_) { return "Time zone unavailable"; }
  }
  function toggleMember(id) {
    setSelectedIds((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);
  }

  async function createMeeting() {
    if (!summary.trim() || busy || !calendarConnected) return;
    setBusy(true);
    setError("");
    try {
      const external_emails = externalGuests.split(/[;,\n]/).map((x) => x.trim()).filter(Boolean);
      const created = await onCreate({
        request_id: requestIdRef.current,
        summary: summary.trim(),
        attendee_member_ids: selectedIds,
        external_emails,
        client_id: clientId || null,
        duration_minutes: parseInt(duration, 10),
      });
      setResult(created);
    } catch (err) {
      setError(err.message || "Could not create the meeting");
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <div className="cb-overlay">
        <div className="cb-modal" style={{ maxWidth: 520 }}>
          <div className="cb-modal-head">
            <div className="cb-modal-title" style={{ display: "flex", alignItems: "center", gap: 8 }}><Video size={17} />Meeting created</div>
            <button className="cb-icon-btn" onClick={onClose}><X size={16} /></button>
          </div>
          <div className="cb-modal-body">
            <div style={{ fontWeight: 650, marginBottom: 8 }}>{result.summary}</div>
            <div className="cb-hint">Google Calendar invitations were sent and Clockbook has started tracking this as an ad hoc meeting.</div>
          </div>
          <div className="cb-modal-foot">
            <button className="cb-btn cb-btn-ghost" onClick={onClose}>Done</button>
            {result.meet_url && <a className="cb-btn cb-btn-primary" href={result.meet_url} target="_blank" rel="noreferrer"><Video size={14} />Join Google Meet</a>}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="cb-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="cb-modal" style={{ maxWidth: 560 }}>
        <div className="cb-modal-head">
          <div className="cb-modal-title" style={{ display: "flex", alignItems: "center", gap: 8 }}><Video size={17} />Quick Meeting</div>
          <button className="cb-icon-btn" disabled={busy} onClick={onClose}><X size={16} /></button>
        </div>
        <div className="cb-modal-body">
          {!calendarConnected ? (
            <div className="cb-empty">
              Connect Google Calendar first so Clockbook can create the real event and send invitations.
              <div style={{ marginTop: 12 }}><button className="cb-btn cb-btn-primary" onClick={onReconnectCalendar}>Connect Google Calendar</button></div>
            </div>
          ) : (
            <>
              <div className="cb-field">
                <label className="cb-label">Meeting name</label>
                <input spellCheck={false} lang="en" className="cb-input" value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="e.g. Year-end query discussion" autoFocus />
              </div>
              <div className="cb-field">
                <label className="cb-label">Client (optional)</label>
                <SearchableSelect
                  options={clients.filter(c => c.name !== "Internal Support")}
                  value={clientId}
                  onChange={setClientId}
                  placeholder="Internal / no client"
                  getLabel={(c) => c.name}
                  allowClear
                  clearLabel="Internal / no client"
                />
              </div>
              <div className="cb-field">
                <label className="cb-label">Invite Clockbook users</label>
                <input className="cb-input" type="search" value={userSearch} onChange={e => setUserSearch(e.target.value)} placeholder="Search users by name or email..." aria-label="Search invitees" style={{marginBottom:6}} />
                <div style={{ border: "1px solid var(--line)", borderRadius: 8, padding: 8, maxHeight: 180, overflowY: "auto" }}>
                  {matchingMembers.length === 0 && <div className="cb-hint">No matching users.</div>}
                  {matchingMembers.map((m) => (
                    <label key={m.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 4px", cursor: m.email ? "pointer" : "not-allowed", opacity: m.email ? 1 : 0.55 }}>
                      <input type="checkbox" checked={selectedIds.includes(m.id)} disabled={!m.email} onChange={() => toggleMember(m.id)} />
                      <span>{m.name}</span>
                      <span className="cb-hint" style={{ marginLeft: "auto" }}>{m.email || "No email"}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="cb-field">
                <label className="cb-label">External guests (optional)</label>
                <input spellCheck={false} lang="en" className="cb-input" value={externalGuests} onChange={(e) => setExternalGuests(e.target.value)} placeholder="name@example.com, another@example.com" />
                <div className="cb-hint">Separate multiple email addresses with commas.</div>
              </div>
              <div className="cb-field">
                <label className="cb-label">Planned duration</label>
                <select className="cb-select" value={duration} onChange={(e) => setDuration(e.target.value)}>
                  <option value="15">15 minutes</option>
                  <option value="30">30 minutes</option>
                  <option value="45">45 minutes</option>
                  <option value="60">60 minutes</option>
                </select>
              </div>
              {selectedMembers.length > 0 && <div className="cb-field">
                <label className="cb-label">Local times for invitees (meeting starts now)</label>
                <div style={{border:"1px solid var(--line)", borderRadius:8, padding:9}}>
                  {selectedMembers.map(m => <div key={m.id} style={{display:"flex", justifyContent:"space-between", gap:10, marginBottom:5, flexWrap:"wrap"}}>
                    <span>{m.name}</span><span className="cb-hint">{inviteeLocalTime(m)} · {m.timezone_name || "Browser time zone fallback"}</span>
                  </div>)}
                </div>
                <div className="cb-hint">Times use each member's saved IANA time zone. External guests are not included.</div>
              </div>}
              {error && <div className="cb-error">{error}</div>}
              {error && error.toLowerCase().includes("reconnect") && (
                <div style={{ marginTop: 10 }}><button className="cb-btn cb-btn-ghost" onClick={onReconnectCalendar}>Reconnect Google Calendar</button></div>
              )}
            </>
          )}
        </div>
        {calendarConnected && (
          <div className="cb-modal-foot">
            <button className="cb-btn cb-btn-ghost" disabled={busy} onClick={onClose}>Cancel</button>
            <button className="cb-btn cb-btn-primary" disabled={!summary.trim() || busy} onClick={createMeeting}>
              <Video size={14} />{busy ? "Creating..." : "Create & Start Meeting"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function LearningDevelopmentTaskModal({ roles, onClose, onCreate }) {
  const [name, setName] = useState(BUILTIN_LEARNING_TASK_TYPE);
  const [role, setRole] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function create(startImmediately) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onCreate({
        client_id: "",
        client_name: "",
        name: name.trim() || BUILTIN_LEARNING_TASK_TYPE,
        role,
        task_type: BUILTIN_LEARNING_TASK_TYPE,
      }, startImmediately);
    } catch (err) {
      setError(err.message || "Could not add Learning & Development task");
      setBusy(false);
    }
  }

  return (
    <div className="cb-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="cb-modal" style={{ maxWidth: 500 }}>
        <div className="cb-modal-head">
          <div className="cb-modal-title" style={{ display: "flex", alignItems: "center", gap: 8 }}><GraduationCap size={17} />Learning & Development</div>
          <button className="cb-icon-btn" disabled={busy} onClick={onClose}><X size={16} /></button>
        </div>
        <div className="cb-modal-body">
          <div className="cb-hint" style={{ marginBottom: 14 }}>
            Add the task now. Major Category, Topic and What I Learned are only required when you submit it.
          </div>
          <div className="cb-field">
            <label className="cb-label">Task name</label>
            <input spellCheck={false} lang="en" className="cb-input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </div>
          <div className="cb-field">
            <label className="cb-label">Role</label>
            <select className="cb-select" value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="">Select later / no role</option>
              {roles.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
            </select>
          </div>
          {error && <div className="cb-error">{error}</div>}
        </div>
        <div className="cb-modal-foot">
          <button type="button" className="cb-btn cb-btn-ghost" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="button" className="cb-btn cb-btn-primary" disabled={busy} onClick={() => create(false)}>
            {busy ? "Adding..." : "Add to Dashboard"}
          </button>
          <button type="button" className="cb-btn cb-btn-primary" disabled={busy} onClick={() => create(true)}>
            {busy ? "Adding..." : "Add & Start"}
          </button>
        </div>
      </div>
    </div>
  );
}

function AdHocMeetingModal({ members, currentUser, onClose, onStart }) {
  const [colleagueId, setColleagueId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const options = members.filter((m) => m.id !== currentUser.id);

  async function start() {
    if (!colleagueId || busy) return;
    setBusy(true);
    setError("");
    try {
      await onStart(colleagueId);
    } catch (err) {
      setError(err.message || "Could not start the meeting");
      setBusy(false);
    }
  }

  return (
    <div className="cb-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="cb-modal" style={{ maxWidth: 460 }}>
        <div className="cb-modal-head">
          <div className="cb-modal-title" style={{ display: "flex", alignItems: "center", gap: 8 }}><Video size={17} />Ad hoc meeting</div>
          <button className="cb-icon-btn" disabled={busy} onClick={onClose}><X size={16} /></button>
        </div>
        <div className="cb-modal-body">
          <div className="cb-hint" style={{ marginBottom: 14 }}>Start tracking a quick meeting or collaboration with a colleague.</div>
          <div className="cb-field">
            <label className="cb-label">Who are you meeting with?</label>
            <select className="cb-select" value={colleagueId} onChange={(e) => setColleagueId(e.target.value)} autoFocus>
              <option value="">Select a colleague...</option>
              {options.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
          {error && <div className="cb-error" style={{ marginTop: 12 }}>{error}</div>}
        </div>
        <div className="cb-modal-foot">
          <button className="cb-btn cb-btn-ghost" disabled={busy} onClick={onClose}>Cancel</button>
          <button className="cb-btn cb-btn-primary" disabled={!colleagueId || busy} onClick={start}>
            <Play size={14} />{busy ? "Starting..." : "Start meeting"}
          </button>
        </div>
      </div>
    </div>
  );
}

function AdHocMeetingFinishModal({ task, members, currentUser, onClose, onConfirm }) {
  const namePrefix = "Ad hoc meeting with ";
  const existingName = task.name && task.name.startsWith(namePrefix) ? task.name.slice(namePrefix.length) : "";
  const existingColleague = members.find((m) => m.id !== currentUser.id && m.name === existingName);
  const [colleagueId, setColleagueId] = useState(existingColleague ? existingColleague.id : "");
  const [interaction, setInteraction] = useState("general");
  const [context, setContext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const options = members.filter((m) => m.id !== currentUser.id);
  const isCalendarQuickMeeting = !!task.source_calendar_event_id;
  const valid = context.trim().length >= 3 && (interaction === "general" ? (isCalendarQuickMeeting || !!colleagueId) : !!colleagueId);

  async function finish() {
    if (!valid || busy) return;
    setBusy(true);
    setError("");
    try {
      await onConfirm(task.id, colleagueId, interaction, context.trim());
    } catch (err) {
      setError(err.message || "Could not complete the meeting");
      setBusy(false);
    }
  }

  return (
    <div className="cb-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="cb-modal" style={{ maxWidth: 500 }}>
        <div className="cb-modal-head">
          <div className="cb-modal-title" style={{ display: "flex", alignItems: "center", gap: 8 }}><Video size={17} />Complete ad hoc meeting</div>
          <button className="cb-icon-btn" disabled={busy} onClick={onClose}><X size={16} /></button>
        </div>
        <div className="cb-modal-body">
          <div className="cb-field">
            <label className="cb-label">Who was the meeting with?</label>
            <select className="cb-select" value={colleagueId} onChange={(e) => setColleagueId(e.target.value)} autoFocus>
              <option value="">{isCalendarQuickMeeting ? "No single colleague / multiple or external guests" : "Select a colleague..."}</option>
              {options.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
          <div className="cb-field">
            <label className="cb-label">What kind of interaction was it?</label>
            <div className="cb-tabs" style={{ width: "100%" }}>
              <button type="button" className={`cb-tab ${interaction === "general" ? "active" : ""}`} onClick={() => setInteraction("general")}>General meeting</button>
              <button type="button" className={`cb-tab ${interaction === "helped" ? "active" : ""}`} onClick={() => setInteraction("helped")}>I helped them</button>
              <button type="button" className={`cb-tab ${interaction === "received" ? "active" : ""}`} onClick={() => setInteraction("received")}>They helped me</button>
            </div>
          </div>
          <div className="cb-field">
            <label className="cb-label">What was it about?</label>
            <textarea spellCheck={false} lang="en" className="cb-input" rows={3} value={context} onChange={(e) => setContext(e.target.value)} placeholder="Brief context..." />
            <div className="cb-hint">Required. This becomes the meeting/support context in Clockbook.</div>
          </div>
          {error && <div className="cb-error">{error}</div>}
        </div>
        <div className="cb-modal-foot">
          <button className="cb-btn cb-btn-ghost" disabled={busy} onClick={onClose}>Cancel</button>
          <button className="cb-btn cb-btn-primary" disabled={!valid || busy} onClick={finish}>
            <CheckCircle2 size={14} />{busy ? "Completing..." : "Complete meeting"}
          </button>
        </div>
      </div>
    </div>
  );
}

function ManualHelpModal({ members, currentUser, onClose, onConfirm }) {
  const [direction, setDirection] = useState("helped");
  const [colleagueId, setColleagueId] = useState("");
  const [hours, setHours] = useState("0");
  const [minutes, setMinutes] = useState("");
  const [context, setContext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const options = members.filter((m) => m.id !== currentUser.id);
  const seconds = (parseInt(hours || "0", 10) * 3600) + (parseInt(minutes || "0", 10) * 60);

  async function save() {
    if (!colleagueId || seconds <= 0 || !context.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await onConfirm(direction, colleagueId, seconds, context.trim());
    } catch (err) {
      setError(err.message || "Could not log the help");
      setBusy(false);
    }
  }

  return (
    <div className="cb-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="cb-modal" style={{ maxWidth: 520 }}>
        <div className="cb-modal-head">
          <div className="cb-modal-title" style={{ display: "flex", alignItems: "center", gap: 8 }}><HeartHandshake size={17} />Log colleague help</div>
          <button className="cb-icon-btn" disabled={busy} onClick={onClose}><X size={16} /></button>
        </div>
        <div className="cb-modal-body">
          <div className="cb-field">
            <label className="cb-label">Type</label>
            <div className="cb-tabs" style={{ width: "fit-content" }}>
              <button type="button" className={`cb-tab ${direction === "helped" ? "active" : ""}`} onClick={() => setDirection("helped")}>I helped someone</button>
              <button type="button" className={`cb-tab ${direction === "received" ? "active" : ""}`} onClick={() => setDirection("received")}>I received help</button>
            </div>
          </div>
          <div className="cb-field" style={{ marginTop: 14 }}>
            <label className="cb-label">Colleague</label>
            <select className="cb-select" value={colleagueId} onChange={(e) => setColleagueId(e.target.value)}>
              <option value="">Select a colleague...</option>
              {options.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
          <div className="cb-field-row" style={{ marginTop: 14 }}>
            <div className="cb-field" style={{ flex: "none" }}>
              <label className="cb-label">Hours</label>
              <input type="number" min="0" className="cb-input" style={{ width: 80 }} value={hours} onChange={(e) => setHours(e.target.value)} />
            </div>
            <div className="cb-field" style={{ flex: "none" }}>
              <label className="cb-label">Minutes</label>
              <input type="number" min="0" max="59" className="cb-input" style={{ width: 80 }} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
            </div>
          </div>
          <div className="cb-field" style={{ marginTop: 14 }}>
            <label className="cb-label">What was the help about?</label>
            <textarea spellCheck={false} lang="en" className="cb-input" rows={3} value={context} onChange={(e) => setContext(e.target.value)} placeholder="Briefly describe the help given or received" required />
          </div>
          {error && <div className="cb-error" style={{ marginTop: 12 }}>{error}</div>}
        </div>
        <div className="cb-modal-foot">
          <button className="cb-btn cb-btn-ghost" disabled={busy} onClick={onClose}>Cancel</button>
          <button className="cb-btn cb-btn-primary" disabled={!colleagueId || seconds <= 0 || !context.trim() || busy} onClick={save}>
            {busy ? "Saving..." : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}

// Shared between the idle "forgot to track" prompt and the sleep-alert prompt, so both
// entry points into "I helped" / "I received help" use the exact same picker.
function ColleaguePickerModal({ title, members, currentUser, initialSeconds, onClose, onConfirm }) {
  const [colleagueId, setColleagueId] = useState("");
  const [context, setContext] = useState("");
  const [busy, setBusy] = useState(false);
  // Frozen once, at the moment this opens, so the field doesn't shift under the person while
  // they're looking at or editing it, same fix already applied to the Complete modal
  const [frozenSeconds] = useState(initialSeconds);
  const initialMinutes = Math.round(frozenSeconds / 60);
  const [hours, setHours] = useState(String(Math.floor(initialMinutes / 60)));
  const [minutes, setMinutes] = useState(String(initialMinutes % 60));
  const editedSeconds = (parseInt(hours || "0", 10) * 3600) + (parseInt(minutes || "0", 10) * 60);
  const roundedInitialSeconds = Math.floor(initialMinutes / 60) * 3600 + (initialMinutes % 60) * 60;
  const isAdjusted = editedSeconds !== roundedInitialSeconds;
  const options = members.filter((m) => m.id !== currentUser.id);
  return (
    <div className="cb-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cb-modal">
        <div className="cb-modal-head">
          <div className="cb-modal-title">{title}</div>
          <button className="cb-icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="cb-modal-body">
          <div className="cb-field">
            <label className="cb-label">Colleague</label>
            <select className="cb-select" value={colleagueId} onChange={(e) => setColleagueId(e.target.value)}>
              <option value="">Select someone</option>
              {options.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
          <div className="cb-field-row" style={{ marginTop: 12 }}>
            <div className="cb-field" style={{ flex: "none" }}>
              <label className="cb-label">Hours</label>
              <input type="number" min="0" className="cb-input" style={{ width: 70 }} value={hours} onChange={(e) => setHours(e.target.value)} />
            </div>
            <div className="cb-field" style={{ flex: "none" }}>
              <label className="cb-label">Minutes</label>
              <input type="number" min="0" max="59" className="cb-input" style={{ width: 70 }} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
            </div>
          </div>
          <div className="cb-hint" style={{ marginTop: 6 }}>
            Based on how long this computer looked inactive{isAdjusted ? ", you are changing this" : ""}.
          </div>
          <div className="cb-field" style={{ marginTop: 12 }}>
            <label className="cb-label">What was the help about?</label>
            <textarea spellCheck={false} lang="en"
              className="cb-input"
              rows={3}
              value={context}
              onChange={(e) => setContext(e.target.value)}
              placeholder="Briefly describe the help given or received"
              required
            />
          </div>
        </div>
        <div className="cb-modal-foot">
          <button className="cb-btn cb-btn-ghost" disabled={busy} onClick={onClose}>Cancel</button>
          <button
            className="cb-btn cb-btn-primary" disabled={!colleagueId || !context.trim() || busy || editedSeconds <= 0}
            onClick={async () => { setBusy(true); await onConfirm(colleagueId, editedSeconds, isAdjusted, context.trim()); }}
          >
            Confirm
          </button>
        </div>
      </div>
    </div>
  );
}

// Build the exact active/no-timer slices represented by a recovery reminder. Completed
// slices are kept when the screen locks; the current slice resumes from unlock without
// ever counting the away interval in between.
function noTrackAlertWindows(alert, endMs = Date.now()) {
  if (!alert) return [];
  const completed = Array.isArray(alert.windows)
    ? alert.windows
        .map((w) => ({ start: Number(w?.start), end: Number(w?.end) }))
        .filter((w) => Number.isFinite(w.start) && Number.isFinite(w.end) && w.end > w.start)
    : [];
  const since = Number(alert.since);
  const currentEnd = Number(alert.until || endMs);
  if (Number.isFinite(since) && Number.isFinite(currentEnd) && currentEnd > since) {
    completed.push({ start: since, end: currentEnd });
  }
  return completed;
}

function noTrackAlertGapMs(alert, endMs = Date.now()) {
  return noTrackAlertWindows(alert, endMs).reduce((sum, w) => sum + Math.max(0, w.end - w.start), 0);
}

// The "no clock running for a while" nudge, entirely separate from the sleep/lock alert
// above, this fires when the computer has been genuinely active with nothing tracked.
function IdleNoTrackModal({ alert, members, currentUser, onSnooze, onStartNew, onHelp }) {
  const [mode, setMode] = useState("main"); // "main" | "snooze" | "forgot" | "helped" | "received"
  const [customValue, setCustomValue] = useState("");
  const [customUnit, setCustomUnit] = useState("minutes");
  const [busy, setBusy] = useState(false);
  // The untracked time keeps growing for as long as this sits open and unanswered, someone
  // helping a colleague for 25 minutes shouldn't have that logged as the 10 minutes it took
  // to first trigger this popup, so this recomputes live rather than using a frozen value
  // from the moment it first appeared.
  const [liveNow, setLiveNow] = useState(Date.now());
  const [forgotDecisionAt, setForgotDecisionAt] = useState(null);
  useEffect(() => {
    const iv = setInterval(() => setLiveNow(Date.now()), 1000);
    return () => clearInterval(iv);
  }, []);
  // Clicking "Yes, I forgot" freezes the amount the person is deciding how to allocate.
  // Going Back resumes the live view.
  const effectiveNow = mode === "forgot" && forgotDecisionAt ? forgotDecisionAt : liveNow;
  const gapMs = noTrackAlertGapMs(alert, effectiveNow);

  if (mode === "helped" || mode === "received") {
    return (
      <ColleaguePickerModal
        title={mode === "helped" ? "Who did you help?" : "Who helped you?"}
        members={members}
        currentUser={currentUser}
        initialSeconds={gapMs / 1000}
        onClose={() => setMode("main")}
        onConfirm={(colleagueId, seconds, isAdjusted, context) => onHelp(mode, colleagueId, seconds, isAdjusted, context)}
      />
    );
  }

  return (
    <div className="cb-overlay">
      <div className="cb-modal">
        <div className="cb-modal-head">
          <div className="cb-modal-title">Did you forget to start a clock?</div>
        </div>
        <div className="cb-modal-body">
          {mode === "main" && (
            <div style={{ lineHeight: 1.5 }}>
              This computer looks like it has been active for about <strong style={{ whiteSpace: "nowrap" }}>{niceDuration(gapMs)}</strong> with nothing being tracked.
            </div>
          )}
          {mode === "forgot" && (
            <div>
              <div style={{ lineHeight: 1.5, marginBottom: 14 }}>
                You have about <strong style={{ whiteSpace: "nowrap" }}>{niceDuration(gapMs)}</strong> of untracked time. How should the new task start?
              </div>
              <div className="cb-hint">
                Include lost time backdates the new task by this amount. Start fresh begins the new task from now with no recovered time.
              </div>
            </div>
          )}
          {mode === "snooze" && (
            <div>
              <div className="cb-field-row" style={{ marginBottom: 14, flexWrap: "wrap", gap: 10 }}>
                <button className="cb-btn" disabled={busy} onClick={() => onSnooze(15 * 60000)}>15 min</button>
                <button className="cb-btn" disabled={busy} onClick={() => onSnooze(30 * 60000)}>30 min</button>
                <button className="cb-btn" disabled={busy} onClick={() => onSnooze(60 * 60000)}>1 hour</button>
              </div>
              <label className="cb-label" style={{ display: "block", marginBottom: 6 }}>Custom</label>
              <div style={{ display: "flex", alignItems: "stretch", flexWrap: "wrap", gap: 10 }}>
                <input
                  type="number" min="1" className="cb-input"
                  style={{ width: 100, flex: "0 0 100px", height: 42, boxSizing: "border-box", margin: 0 }}
                  value={customValue} onChange={(e) => setCustomValue(e.target.value)}
                />
                <select
                  className="cb-select"
                  style={{ flex: "1 1 150px", minWidth: 130, height: 42, boxSizing: "border-box", margin: 0 }}
                  value={customUnit}
                  onChange={(e) => setCustomUnit(e.target.value)}
                >
                  <option value="minutes">minutes</option>
                  <option value="hours">hours</option>
                </select>
                <button
                  className="cb-btn cb-btn-primary"
                  style={{ flex: "0 0 auto", whiteSpace: "nowrap", height: 42, boxSizing: "border-box", margin: 0, alignSelf: "stretch" }}
                  disabled={!customValue || busy}
                  onClick={() => onSnooze(parseInt(customValue, 10) * (customUnit === "hours" ? 3600000 : 60000))}
                >
                  Remind me
                </button>
              </div>
            </div>
          )}
        </div>
        <div className="cb-modal-foot">
          {mode === "main" && (
            <>
              <button className="cb-btn" disabled={busy} onClick={() => setMode("snooze")}>No</button>
              <button className="cb-btn" disabled={busy} onClick={() => setMode("received")}>I received help</button>
              <button className="cb-btn" disabled={busy} onClick={() => setMode("helped")}>I helped someone</button>
              <button className="cb-btn cb-btn-primary" disabled={busy} onClick={() => { setForgotDecisionAt(Date.now()); setMode("forgot"); }}>
                Yes, I forgot
              </button>
            </>
          )}
          {mode === "forgot" && (
            <>
              <button className="cb-btn cb-btn-ghost" disabled={busy} onClick={() => { setForgotDecisionAt(null); setMode("main"); }}>Back</button>
              <button className="cb-btn" disabled={busy} onClick={async () => { setBusy(true); await onStartNew(gapMs, false, effectiveNow, []); }}>
                Start fresh
              </button>
              <button className="cb-btn cb-btn-primary" disabled={busy} onClick={async () => {
                setBusy(true);
                await onStartNew(gapMs, true, effectiveNow, noTrackAlertWindows(alert, effectiveNow));
              }}>
                Include {niceDuration(gapMs)}
              </button>
            </>
          )}
          {mode === "snooze" && (
            <button className="cb-btn cb-btn-ghost" style={{ marginRight: "auto" }} onClick={() => setMode("main")}>Back</button>
          )}
        </div>
      </div>
    </div>
  );
}

// Keep this rule aligned with the server's _task_belongs_to_local_work_date.
function taskEligibleForRecovery(task, memberId, todayKey, timeZone) {
  if (!task || task.owner_id !== memberId || !["todo", "paused"].includes(task.status) || !todayKey) return false;
  const segments = task.segments || [];
  if (segments.some(seg => workDateKeyInTimeZone(seg?.start, timeZone) === todayKey)) return true;
  if (segments.length) return false;
  if (task.execution_date) return task.execution_date === todayKey;
  if (task.plan_for_later) return false;
  return workDateKeyInTimeZone(task.created_at, timeZone) === todayKey;
}

function ForgottenTimeRecoveryModal({
  gapMs, tasks, currentUser, clients, templates, members, bankAccounts, roles, taskTypes,
  onAddClient, onClose, onRecoverSplit, onCreateRecoveryTask, previewOnly = false, now = Date.now(),
}) {
  // Recovery allocations are whole seconds. Always round down so the requested amount can
  // never exceed the exact active/no-timer window by a fractional second.
  const recoveredSeconds = Math.max(1, Math.floor(gapMs / 1000));
  const allocationIdRef = useRef(1);
  const [createdTasks, setCreatedTasks] = useState([]);
  const [showTaskCreator, setShowTaskCreator] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const timeZone = currentUser?.timezone_name || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const todayKey = workDateKeyInTimeZone(now, timeZone);
  const eligibleTasks = useMemo(() => {
    const combined = [...(tasks || []), ...createdTasks];
    const seen = new Set();
    return combined.filter((t) => {
      if (!t || seen.has(t.id)) return false;
      seen.add(t.id);
      return taskEligibleForRecovery(t, currentUser.id, todayKey, timeZone);
    }).sort((a, b) => {
      const rank = (t) => t.status === "paused" ? 0 : 1;
      return rank(a) - rank(b) || String(a.client_name || "").localeCompare(String(b.client_name || "")) || String(a.name || "").localeCompare(String(b.name || ""));
    });
  }, [tasks, createdTasks, currentUser.id, todayKey, timeZone]);

  const [allocations, setAllocations] = useState(() => [{ id: 1, taskId: "", seconds: 0 }]);

  useEffect(() => {
    if (!allocations[0]?.taskId && eligibleTasks[0]?.id) {
      setAllocations((prev) => prev.map((row, index) => index === 0 ? { ...row, taskId: eligibleTasks[0].id } : row));
    }
  }, [eligibleTasks]); // eslint-disable-line react-hooks/exhaustive-deps

  const secondsBeforeLast = allocations.slice(0, -1).reduce((sum, row) => sum + Math.max(0, Number(row.seconds) || 0), 0);
  const remainingSeconds = Math.max(0, recoveredSeconds - secondsBeforeLast);
  const allocatedSeconds = secondsBeforeLast + remainingSeconds;
  const overAllocated = secondsBeforeLast >= recoveredSeconds && allocations.length > 1;

  function addAllocation(taskId = "") {
    setAllocations((prev) => {
      const priorBeforeLast = prev.slice(0, -1).reduce((sum, row) => sum + Math.max(0, Number(row.seconds) || 0), 0);
      const priorRemaining = Math.max(0, recoveredSeconds - priorBeforeLast);
      const next = prev.map((row, index) => index === prev.length - 1 ? { ...row, seconds: priorRemaining } : row);
      return [...next, { id: ++allocationIdRef.current, taskId, seconds: 0 }];
    });
  }

  function removeAllocation(id) {
    setAllocations((prev) => prev.length <= 1 ? prev : prev.filter((row) => row.id !== id));
  }

  function updateAllocation(id, patch) {
    setAllocations((prev) => prev.map((row) => row.id === id ? { ...row, ...patch } : row));
  }

  async function createRecoveryTask(payloads) {
    if (!payloads || payloads.length !== 1) throw new Error("Create one task at a time for recovered time");
    const created = await onCreateRecoveryTask(payloads[0]);
    setCreatedTasks((prev) => [created, ...prev]);
    addAllocation(created.id);
    setShowTaskCreator(false);
  }

  async function recover() {
    if (busy) return;
    setError("");
    const normalized = allocations.map((row, index) => ({
      task_id: row.taskId,
      seconds: index === allocations.length - 1 ? remainingSeconds : Math.max(0, Math.round(Number(row.seconds) || 0)),
    }));
    if (normalized.some((row) => !row.task_id)) {
      setError("Select a task for every recovery allocation.");
      return;
    }
    if (normalized.some(row => !eligibleTasks.some(task => task.id === row.task_id))) {
      setError("A selected task is no longer available for today's recovery. Select another task.");
      return;
    }
    if (new Set(normalized.map((row) => row.task_id)).size !== normalized.length) {
      setError("Use each task only once in the recovery split.");
      return;
    }
    if (overAllocated || normalized.some((row) => row.seconds < 1) || normalized.reduce((sum, row) => sum + row.seconds, 0) !== recoveredSeconds) {
      setError("The split must allocate exactly the full forgotten-time amount.");
      return;
    }
    setBusy(true);
    try {
      await onRecoverSplit(normalized, recoveredSeconds);
    } catch (err) {
      setError(err.message || "Could not recover the forgotten time");
      setBusy(false);
    }
  }

  return (
    <>
      <div className="cb-overlay" onMouseDown={(e) => { if (previewOnly && e.target === e.currentTarget && !busy) onClose(); }}>
        <div className="cb-modal" style={{ width: "min(760px, calc(100vw - 28px))" }}>
          <div className="cb-modal-head">
            <div className="cb-modal-title">{previewOnly ? "Test forgotten time recovery" : "Recover forgotten time"}</div>
            {previewOnly && <button className="cb-icon-btn" disabled={busy} onClick={onClose}><X size={16} /></button>}
          </div>
          <div className="cb-modal-body">
            {previewOnly && (
              <div style={{ padding: "9px 11px", border: "1px solid #D7B46A", borderRadius: 9, background: "#FFF9EA", marginBottom: 12, fontSize: 13 }}>
                <strong>Preview mode.</strong> Nothing in this window will save time, create tasks, or change ClockBook data.
              </div>
            )}
            <div style={{ padding: "10px 12px", border: "1px solid var(--line)", borderRadius: 10, background: "var(--paper)", marginBottom: 14 }}>
              <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                <div style={{ fontWeight: 700 }}>Recover {niceDuration(gapMs)}</div>
                <div className="cb-mono" style={{ fontSize: 12.5, color: overAllocated ? "#B42318" : "var(--ink-soft)" }}>
                  Allocated {niceDuration(allocatedSeconds * 1000)} / {niceDuration(gapMs)}
                </div>
              </div>
              <div className="cb-hint" style={{ marginTop: 3 }}>Every split remains a manual adjustment and is flagged as <strong>Forgotten time recovered</strong>.</div>
            </div>

            <div className="cb-hint" style={{ marginBottom: 10 }}>
              {previewOnly ? "Add tasks in chronological order to test the split. The final row receives the exact remaining time. Preview mode will not start or change any timer." : "Add the tasks in chronological order. The final row receives the exact remaining time and will continue from now after recovery."}
            </div>

            <div style={{ display: "grid", gap: 8 }}>
              {allocations.map((row, index) => {
                const isLast = index === allocations.length - 1;
                const rowSeconds = isLast ? remainingSeconds : Math.max(0, Number(row.seconds) || 0);
                const selectedElsewhere = new Set(allocations.filter((r) => r.id !== row.id).map((r) => r.taskId).filter(Boolean));
                const taskOptions = eligibleTasks.filter((t) => !selectedElsewhere.has(t.id) || t.id === row.taskId);
                return (
                  <div key={row.id} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 145px 34px", gap: 8, alignItems: "end", padding: "10px", border: "1px solid var(--line)", borderRadius: 10, background: "var(--paper)" }}>
                    <div className="cb-field" style={{ margin: 0 }}>
                      <label className="cb-label">{index + 1}. Task</label>
                      <SearchableSelect
                        options={taskOptions}
                        value={row.taskId}
                        onChange={(value) => updateAllocation(row.id, { taskId: value })}
                        placeholder="Search today's tasks..."
                        getLabel={(t) => `${t.client_name ? `${t.client_name} - ` : ""}${taskDisplayHeading(t)}`}
                        getSecondary={(t) => `${t.status === "paused" ? "In progress" : "To do"}${taskPeriodContext(t) ? ` · ${taskPeriodContext(t)}` : ""}`}
                      />
                    </div>
                    <div className="cb-field" style={{ margin: 0 }}>
                      <label className="cb-label">Duration</label>
                      {isLast ? (
                        <div className="cb-input cb-mono" style={{ background: "var(--paper-soft)", display: "flex", alignItems: "center" }}>{formatHM(rowSeconds)}</div>
                      ) : (
                        <div style={{ position: "relative" }}>
                          <input
                            type="number" min="0" step="0.5" className="cb-input" style={{ paddingRight: 42 }}
                            value={rowSeconds ? Math.round((rowSeconds / 60) * 10) / 10 : ""}
                            onChange={(e) => updateAllocation(row.id, { seconds: Math.max(0, Math.round((Number(e.target.value) || 0) * 60)) })}
                            aria-label={`Minutes for allocation ${index + 1}`}
                          />
                          <span className="cb-hint" style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)" }}>min</span>
                        </div>
                      )}
                    </div>
                    <button type="button" className="cb-icon-btn cb-btn-danger" title="Remove allocation" disabled={allocations.length <= 1 || busy} onClick={() => removeAllocation(row.id)}><Trash2 size={14} /></button>
                  </div>
                );
              })}
            </div>

            <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
              <button type="button" className="cb-btn cb-btn-sm" disabled={busy || allocations.length >= 20} onClick={() => addAllocation()}><Plus size={13} />Split to another task</button>
              <button type="button" className="cb-btn cb-btn-sm cb-btn-ghost" disabled={busy} onClick={() => setShowTaskCreator(true)}><Plus size={13} />Create new task</button>
            </div>

            {overAllocated && <div className="cb-error" style={{ marginTop: 12 }}>The earlier allocations already use all available forgotten time. Reduce one of them so the final task has time remaining.</div>}
            {error && <div className="cb-error" style={{ marginTop: 12 }}>{error}</div>}
          </div>
          <div className="cb-modal-foot">
            {previewOnly && <button type="button" className="cb-btn cb-btn-ghost" disabled={busy} onClick={onClose}>Cancel</button>}
            <button type="button" className="cb-btn cb-btn-primary" disabled={busy || overAllocated || remainingSeconds < 1} onClick={recover}>
              {busy ? (previewOnly ? "Checking..." : "Recovering...") : previewOnly ? `Test ${niceDuration(gapMs)} split across ${allocations.length} task${allocations.length === 1 ? "" : "s"}` : `Recover ${niceDuration(gapMs)} across ${allocations.length} task${allocations.length === 1 ? "" : "s"}`}
            </button>
          </div>
        </div>
      </div>

      {showTaskCreator && (
        <NewTaskModal
          clients={clients} templates={templates} members={members} bankAccounts={bankAccounts}
          roles={roles} taskTypes={taskTypes} currentUser={currentUser}
          recoveringForgottenTime={true} recoveryAllocationOnly={true}
          onClose={() => setShowTaskCreator(false)} onCreate={createRecoveryTask} onAddClient={onAddClient}
        />
      )}
    </>
  );
}

function MeetingClientPickerModal({ meetingSummary, clients, joinHref = null, onClose, onConfirm }) {
  const [meetingKind, setMeetingKind] = useState("client");
  const [clientId, setClientId] = useState("");
  const [busy, setBusy] = useState(false);
  const [joinFallback, setJoinFallback] = useState(false);
  const safeJoinHref = googleMeetHref(joinHref);
  async function confirmMeeting() {
    if (busy || joinFallback) return;
    setBusy(true);
    const tab = safeJoinHref ? reserveMeetingTab(safeJoinHref) : null;
    try {
      const started = await onConfirm({ clientId: meetingKind === "client" ? (clientId || null) : null, internal: meetingKind === "internal" });
      if (started !== true) { closeMeetingTab(tab); setBusy(false); return; }
      if (safeJoinHref && !finishMeetingJoin(tab, safeJoinHref)) {
        setJoinFallback(true);
        setBusy(false);
        return;
      }
      onClose();
    } catch (_) {
      closeMeetingTab(tab);
      setBusy(false);
    }
  }

  return (
    <div className="cb-overlay" onMouseDown={(e) => { if (!busy && e.target === e.currentTarget) onClose(); }}>
      <div className="cb-modal">
        <div className="cb-modal-head">
          <div className="cb-modal-title">Track "{meetingSummary}"</div>
          <button className="cb-icon-btn" disabled={busy} onClick={onClose}><X size={16} /></button>
        </div>
        {joinFallback ? <>
          <div className="cb-modal-body" role="status">
            Your meeting timer has started. The meeting tab could not be opened automatically.
          </div>
          <div className="cb-modal-foot">
            <button className="cb-btn cb-btn-ghost" onClick={onClose}>Close</button>
            <a className="cb-btn cb-btn-primary" href={safeJoinHref} target="_blank" rel="noopener noreferrer">Open Google Meet</a>
          </div>
        </> : <>
        <div className="cb-modal-body">
          <div className="cb-field">
            <label className="cb-label">Meeting type</label>
            <div className="cb-tabs" style={{ width: "fit-content" }}>
              <button type="button" disabled={busy} className={`cb-tab ${meetingKind === "client" ? "active" : ""}`} onClick={() => setMeetingKind("client")}>Client meeting</button>
              <button type="button" disabled={busy} className={`cb-tab ${meetingKind === "internal" ? "active" : ""}`} onClick={() => { setMeetingKind("internal"); setClientId(""); }}>Internal meeting</button>
            </div>
          </div>
          {meetingKind === "client" ? (
            <>
              <div className="cb-field">
                <label className="cb-label">Which client is this for?</label>
                <SearchableSelect
                  options={clients} value={clientId} onChange={setClientId}
                  placeholder="Search clients..." getLabel={(c) => c.name}
                />
              </div>
              <div className="cb-hint">
                Client is optional when the meeting starts. If you leave it blank, ClockBook will ask you to choose a client when you complete the meeting.
                Role and task type can also be filled in later.
              </div>
            </>
          ) : (
            <div className="cb-hint">
              Internal meeting — no client is required. It will be recorded as internal, non-billable meeting time.
            </div>
          )}
        </div>
        <div className="cb-modal-foot">
          <button className="cb-btn cb-btn-ghost" disabled={busy} onClick={onClose}>Cancel</button>
          <button
            className="cb-btn cb-btn-primary" disabled={busy}
            onClick={confirmMeeting}
          >
            {busy ? "Starting..." : safeJoinHref ? "Track & join meeting" : "Start tracking"}
          </button>
        </div>
        </>}
      </div>
    </div>
  );
}

function MeetingAlertModal({ alert, timezone, onDismiss, onPause, onTrackMeeting }) {
  const [busy, setBusy] = useState(false);
  const hasRunningTask = !!alert?.task;
  const isUpcoming = Date.parse(alert?.startsAt || "") > Date.now();
  const timeLabel = meetingTimeLabel(alert, timezone);
  const joinHref = googleMeetHref(alert?.meetUrl);
  return (
    <div className="cb-overlay">
      <div className="cb-modal">
        <div className="cb-modal-head">
          <div className="cb-modal-title">You have a meeting starting</div>
        </div>
        <div className="cb-modal-body cb-meeting-reminder-body">
          <strong className="cb-meeting-reminder-name">{alert.summary}</strong>
          <div className="cb-meeting-reminder-timing">
            {timeLabel && <span><Clock size={14}/> {timeLabel}</span>}
            <span className="cb-meeting-reminder-status">{isUpcoming ? "Starting shortly" : "In progress"}</span>
          </div>
          {hasRunningTask ? <>
            <div className="cb-meeting-reminder-current">
              <small>Currently tracking</small>
              <strong>{alert.task.name}</strong>
              <small>{alert.task.client_name}</small>
            </div>
            <div>Would you like to switch to this meeting?</div>
          </> : <div>Would you like ClockBook to start tracking the meeting?</div>}
        </div>
        <div className="cb-modal-foot cb-meeting-reminder-actions">
          <button className="cb-btn cb-btn-primary" disabled={busy} onClick={onTrackMeeting}>
            {joinHref && <Video size={15}/>}
            {joinHref ? "Track & join meeting" : hasRunningTask ? "Track this meeting instead" : "Track this meeting"}
          </button>
          <div className="cb-meeting-reminder-secondary">
            <button className="cb-btn" disabled={busy} onClick={onDismiss}>{hasRunningTask ? "Keep it running" : "Not now"}</button>
            {hasRunningTask && <button className="cb-btn" disabled={busy} onClick={async () => { setBusy(true); try { await onPause(); } finally { setBusy(false); } }}>Just pause</button>}
          </div>
        </div>
      </div>
    </div>
  );
}

function todaysPromptedMeetingsKey() {
  return "clockbook_prompted_meetings_" + new Date().toISOString().slice(0, 10);
}

function loadPromptedMeetingIds() {
  try {
    const raw = sessionStorage.getItem(todaysPromptedMeetingsKey());
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch (err) {
    return new Set();
  }
}

function savePromptedMeetingIds(set) {
  try {
    sessionStorage.setItem(todaysPromptedMeetingsKey(), JSON.stringify([...set]));
  } catch (err) {
    // if storage is unavailable for any reason, the in-memory set still works for this session
  }
}


function GuidedTour({ onClose, onSetNewTaskOpen, calendarConnected, karbonConnected = false, onConnectCalendar, onRequestNotifications, personalUtilisationVisible = false, automationsVisible = false, quickSwitchVisible = false, onOpenQuickSwitch }) {
  const [notificationPermission, setNotificationPermission] = useState(() => {
    if (!("Notification" in window)) return "unsupported";
    return Notification.permission;
  });

  const steps = [
    {
      title: "Welcome to ClockBook",
      body: "This short tour shows how to plan your work, find tasks, track time, record help and review your own insights.",
      target: null,
    },
    ...(personalUtilisationVisible ? [{
      title: "My utilisation",
      body: "Track your overall and billable utilisation against your assigned targets, where configured. Switch between Today and Week to date to see your progress, target hours and remaining time.",
      target: '[data-tour="personal-utilisation"]',
      placement: "below",
    }] : []),
    {
      title: "Find a client or task quickly",
      body: "Search by client or task name. Choose My tasks for a focused view of your own In Progress and To Do Today tasks, or Just me for your complete dashboard. Expand or collapse task groups as you work.",
      target: '[data-tour="task-search"]',
    },
    {
      title: "Your work and timers",
      body: "To Do Today shows tasks planned for today. Active and paused tasks remain in In Progress, and submitted tasks appear in Submitted Today. Use the play button to start or resume a task, then pause or complete it when needed.",
      target: '[data-tour="task-list-head"]',
      placement: "below",
    },
    {
      title: "Add new work",
      body: "Use New task when the work you need is not already on your dashboard. The next step will open the form so you can see how it works.",
      target: '[data-tour="new-task-button"]',
      placement: "below",
    },
    {
      title: "Create a task",
      body: "Choose the client and use a standard template whenever one is available. Only create a custom task when there is no suitable standard template. Assign work where your access allows it. For work you intend to do today, leave Plan for later unticked and add it to the dashboard. Tick Plan for later only for work intended for another day: it goes to Available work in Planner, not To Do Today. This tour will not create anything.",
      target: '[data-tour="new-task-client"]',
      placement: "above",
      openNewTask: true,
    },
    {
      title: "Track an ad hoc meeting",
      body: "Use Ad hoc meeting for an unscheduled discussion or quick collaboration with a colleague. ClockBook starts a dedicated meeting timer so it stays separate from normal client work. Shortcut: Ctrl+M.",
      target: '[data-tour="ad-hoc-meeting"]',
      placement: "below",
    },
    {
      title: "Create a meeting from anywhere",
      body: "The Meeting button in the top bar is available throughout ClockBook. Once Google Calendar is connected, it can create the calendar meeting and start tracking it without returning to the dashboard. Shortcut: Ctrl+Shift+M.",
      target: '[data-tour="global-meeting"]',
      placement: "below",
    },
    {
      title: "Connect Google Calendar",
      body: calendarConnected
        ? "Your Google Calendar is already connected. ClockBook can use it for calendar meetings and meeting reminders."
        : "Connect Google Calendar so ClockBook can create meetings, show your calendar and recognise meetings that are starting.",
      target: '[data-tour-nav="calendar"]',
      placement: "right",
      actionLabel: calendarConnected ? null : "Connect Google Calendar",
      actionKind: "calendar",
    },
    {
      title: "Allow notifications",
      body: notificationPermission === "granted"
        ? "Browser notifications are already allowed. ClockBook can show meeting and tracking reminders when they are relevant."
        : notificationPermission === "denied"
          ? "Browser notifications are currently blocked. You can enable them later from your browser's site settings."
          : notificationPermission === "unsupported"
            ? "This browser does not expose browser notifications to ClockBook."
            : "Allow browser notifications so ClockBook can show useful meeting and tracking reminders even when you are working in another tab.",
      target: null,
      actionLabel: notificationPermission === "default" ? "Allow notifications" : null,
      actionKind: "notifications",
    },
    {
      title: "Record colleague help",
      body: "Use Helper when you help a colleague or receive help. That keeps collaboration time separate from normal client work.",
      target: '[data-tour="helper"]',
      placement: "below",
    },
    ...(karbonConnected ? [{
      title: "Check your Karbon time",
      body: "Karbon Check lets you compare your ClockBook time with Karbon so you can spot differences before submitting or reviewing your timesheet.",
      target: '[data-tour-nav="reconcile"]',
      placement: "right",
    }] : []),
    {
      title: "Learning & Development",
      body: "Use Learning & Development to record time spent learning and capture what you learned. Your entries build your personal knowledge history in ClockBook.",
      target: '[data-tour-nav="learning"]',
      placement: "right",
    },
    {
      title: "Review your insights",
      body: "Insights shows your tracked work and personal reporting. If you have leave and capacity access, those personal metrics appear there too.",
      target: '[data-tour-nav="insights"]',
      placement: "right",
    },
    {
      title: "Plan your week",
      body: "Planner lets you drag available tasks, work items or client groups onto a working day. Use This week, Next week or the navigation arrows to organise future work. Past days are read-only. Tasks planned for today appear in To Do Today.",
      target: '[data-tour-nav="workweek"]',
      placement: "right",
    },
    {
      title: "Available and missed work",
      body: "Unplanned work stays in Available work across weeks. Move outstanding tasks between days or back to Available work. Missed plans and overdue deadlines remain flagged even after rescheduling. Moving work never changes its original deadline or recorded time.",
      target: '[data-tour-nav="workweek"]',
      placement: "right",
    },
    ...(automationsVisible ? [{
      title: "Automations",
      body: "Authorised administrators use Automations to create recurring schedules and apply reusable schedule templates. Generated tasks enter Planner for daily scheduling. Manage schedules only within your permitted scope.",
      target: '[data-tour-nav="planner"]',
      placement: "right",
    }] : []),
    quickSwitchVisible ? {
      title: "Meet Quick Switch",
      body: "Start, pause, resume and switch between tasks from Windows without returning to ClockBook. Setup is optional and requires the desktop companion. Keep ClockBook open and signed in.",
      target: '[data-tour="quick-switch"]',
      placement: "below",
      actionLabel: "Set up Quick Switch",
      actionKind: "quick-switch",
    } : {
      title: "You are ready",
      body: "You can replay this tour at any time using the Tour button in the top bar.",
      target: null,
    },
  ];
  // Keep existing OAuth resume positions independent of the optional utilisation step.
  const resumeSteps = steps.filter(item => item.target !== '[data-tour="personal-utilisation"]');
  const [activeStepTitle, setActiveStepTitle] = useState(() => {
    try {
      const saved = Number(sessionStorage.getItem("clockbook_guided_tour_resume_step"));
      sessionStorage.removeItem("clockbook_guided_tour_resume_step");
      return Number.isInteger(saved) && saved >= 0 ? resumeSteps[Math.min(saved, resumeSteps.length - 1)].title : steps[0].title;
    } catch (err) {
      return steps[0].title;
    }
  });
  const [targetRect, setTargetRect] = useState(null);
  const activeIndex = steps.findIndex(item => item.title === activeStepTitle);
  const stepIndex = activeIndex >= 0 ? activeIndex : activeStepTitle === "My utilisation" ? steps.findIndex(item => item.title === "Find a client or task quickly") : 0;
  const step = steps[stepIndex];
  const moveStep = offset => setActiveStepTitle(steps[Math.max(0, Math.min(stepIndex + offset, steps.length - 1))].title);

  useEffect(() => {
    if (!onSetNewTaskOpen) return;
    onSetNewTaskOpen(!!step.openNewTask);
  }, [stepIndex, step.openNewTask, onSetNewTaskOpen]);

  useLayoutEffect(() => {
    if (!step.target) {
      setTargetRect(null);
      return;
    }
    let el = null;
    let retryTimer = null;
    let settleTimer = null;
    let cancelled = false;

    const update = () => {
      if (!el) return;
      const r = el.getBoundingClientRect();
      setTargetRect({ left: r.left, top: r.top, width: r.width, height: r.height, bottom: r.bottom, right: r.right });
    };

    const attach = (attempt = 0) => {
      if (cancelled) return;
      el = document.querySelector(step.target);
      if (!el) {
        if (attempt < 12) retryTimer = window.setTimeout(() => attach(attempt + 1), 80);
        else setTargetRect(null);
        return;
      }
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      update();
      settleTimer = window.setTimeout(update, 260);
      window.addEventListener("resize", update);
      window.addEventListener("scroll", update, true);
    };

    attach();
    return () => {
      cancelled = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      if (settleTimer) window.clearTimeout(settleTimer);
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [stepIndex, step.target]);

  const isLast = stepIndex === steps.length - 1;

  async function runStepAction() {
    if (step.actionKind === "quick-switch" && onOpenQuickSwitch) {
      onOpenQuickSwitch();
      return;
    }
    if (step.actionKind === "calendar" && onConnectCalendar) {
      try {
        sessionStorage.setItem("clockbook_guided_tour_resume_step", String(Math.min(resumeSteps.findIndex(item => item.title === step.title) + 1, resumeSteps.length - 1)));
      } catch (err) {
        // If session storage is unavailable the tour simply restarts after the OAuth redirect.
      }
      onConnectCalendar();
      return;
    }
    if (step.actionKind === "notifications" && onRequestNotifications) {
      const permission = await onRequestNotifications();
      if (permission) setNotificationPermission(permission);
    }
  }

  const tooltipWidth = Math.min(390, Math.max(280, window.innerWidth - 32));
  const isQuickSwitchStep = step.actionKind === "quick-switch";
  const tooltipHeightEstimate = isQuickSwitchStep ? 370 : 220;
  let tooltipStyle = {
    position: "fixed", zIndex: 10002, width: tooltipWidth, maxWidth: "calc(100vw - 32px)",
    background: "var(--surface, #fff)", color: "var(--ink, #1f2a24)", border: "1px solid var(--line, #d8ded9)",
    borderRadius: 14, padding: 18, boxShadow: "0 16px 48px rgba(20, 32, 25, .22)",
    ...(isQuickSwitchStep ? {maxHeight:"calc(100vh - 32px)", overflowY:"auto", boxSizing:"border-box"} : {}),
  };
  if (targetRect && !(isQuickSwitchStep && window.innerHeight < 480)) {
    const gap = 14;
    const margin = 16;
    const clampLeft = (value) => Math.min(Math.max(margin, value), Math.max(margin, window.innerWidth - tooltipWidth - margin));
    const clampTop = (value) => Math.min(Math.max(margin, value), Math.max(margin, window.innerHeight - tooltipHeightEstimate - margin));
    const centeredLeft = clampLeft(targetRect.left + (targetRect.width / 2) - (tooltipWidth / 2));
    const centeredTop = clampTop(targetRect.top + (targetRect.height / 2) - (tooltipHeightEstimate / 2));
    const preferred = step.placement || "auto";

    if (preferred === "above") {
      tooltipStyle = { ...tooltipStyle, left: centeredLeft, top: clampTop(targetRect.top - tooltipHeightEstimate - gap) };
    } else if (preferred === "below") {
      const desiredTop = targetRect.bottom + gap;
      const fitsBelow = desiredTop + tooltipHeightEstimate <= window.innerHeight - margin;
      tooltipStyle = { ...tooltipStyle, left: centeredLeft, top: fitsBelow ? desiredTop : clampTop(targetRect.top - tooltipHeightEstimate - gap) };
    } else if (preferred === "right") {
      const desiredLeft = targetRect.right + gap;
      const fitsRight = desiredLeft + tooltipWidth <= window.innerWidth - margin;
      tooltipStyle = fitsRight
        ? { ...tooltipStyle, left: desiredLeft, top: centeredTop }
        : { ...tooltipStyle, left: clampLeft(targetRect.left - tooltipWidth - gap), top: centeredTop };
    } else if (preferred === "left") {
      const desiredLeft = targetRect.left - tooltipWidth - gap;
      const fitsLeft = desiredLeft >= margin;
      tooltipStyle = fitsLeft
        ? { ...tooltipStyle, left: desiredLeft, top: centeredTop }
        : { ...tooltipStyle, left: clampLeft(targetRect.right + gap), top: centeredTop };
    } else {
      const roomBelow = window.innerHeight - targetRect.bottom;
      const roomAbove = targetRect.top;
      tooltipStyle = roomBelow >= tooltipHeightEstimate + gap
        ? { ...tooltipStyle, left: centeredLeft, top: targetRect.bottom + gap }
        : roomAbove >= tooltipHeightEstimate + gap
          ? { ...tooltipStyle, left: centeredLeft, top: targetRect.top - tooltipHeightEstimate - gap }
          : { ...tooltipStyle, left: centeredLeft, top: centeredTop };
    }
  } else {
    tooltipStyle = { ...tooltipStyle, left: "50%", top: "50%", transform: "translate(-50%, -50%)" };
  }

  return createPortal(
    <>
      <div aria-hidden="true" style={{ position: "fixed", inset: 0, zIndex: 10000, background: "transparent" }} />
      {targetRect ? (
        <div
          aria-hidden="true"
          style={{
            position: "fixed", zIndex: 10001, pointerEvents: "none",
            left: Math.max(6, targetRect.left - 6), top: Math.max(6, targetRect.top - 6),
            width: targetRect.width + 12, height: targetRect.height + 12,
            borderRadius: 12, border: "2px solid var(--green, #245c43)",
            boxShadow: "0 0 0 9999px rgba(18, 28, 22, .52)",
          }}
        />
      ) : (
        <div aria-hidden="true" style={{ position: "fixed", inset: 0, zIndex: 10001, background: "rgba(18, 28, 22, .52)", pointerEvents: "none" }} />
      )}
      <div role="dialog" aria-modal="true" aria-label="ClockBook guided tour" style={tooltipStyle}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 10 }}>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--ink-soft, #68736c)" }}>
            Step {stepIndex + 1} of {steps.length}
          </div>
          <button type="button" className="cb-icon-btn" onClick={onClose} aria-label="Skip guided tour" title="Skip tour"><X size={15} /></button>
        </div>
        <div className="cb-serif" style={{ fontSize: 21, fontWeight: 700, marginBottom: 8 }}>{step.title}</div>
        <div style={{ fontSize: 14, lineHeight: 1.55, color: "var(--ink-soft, #58635d)", marginBottom: 18 }}>{step.body}</div>
        {isQuickSwitchStep && (
          <div style={{display:"grid",gap:10,marginBottom:18}}>
            <div style={{background:"var(--paper)",border:"1px solid var(--line)",borderRadius:8,padding:12,display:"grid",gap:9,fontSize:13}}>
              <div style={{fontWeight:600}}>Default shortcuts</div>
              {[[["Ctrl","Alt","Space"],"Open Quick Switch"],[["Ctrl","Alt","X"],"Hide Quick Switch"]].map(([keys,label]) => (
                <div key={label} style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,flexWrap:"wrap"}}>
                  <span style={{display:"inline-flex",alignItems:"center",gap:4,flexWrap:"wrap"}}>
                    {keys.map((key,index) => <Fragment key={key}>{index > 0 && <span aria-hidden="true">+</span>}<kbd style={{background:"var(--surface)",border:"1px solid var(--line-strong)",borderRadius:4,padding:"3px 6px",fontFamily:"inherit",fontWeight:600}}>{key}</kbd></Fragment>)}
                  </span>
                  <span>{label}</span>
                </div>
              ))}
            </div>
            <div className="cb-hint" style={{margin:0,fontSize:12,lineHeight:1.5}}>Download the companion if approved by IT, then pair using the one-time code in its Windows system tray menu. Optionally remember your own trusted device. You can set this up later from Quick Switch in the top bar.</div>
          </div>
        )}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              border: 0, background: "transparent", color: "var(--ink-soft, #58635d)", padding: "8px 0",
              font: "inherit", fontSize: 13, cursor: "pointer", textDecoration: "underline", textUnderlineOffset: 2,
            }}
          >
            {isQuickSwitchStep ? "Maybe later" : "Skip tour"}
          </button>
          <div style={{ display: "flex", gap: 8, marginLeft: "auto", flexWrap: "wrap", justifyContent: "flex-end" }}>
            {step.actionLabel && !isQuickSwitchStep && (
              <button
                type="button"
                onClick={runStepAction}
                style={{
                  minHeight: 36, padding: "8px 13px", borderRadius: 8, border: "1px solid var(--green, #245c43)",
                  background: "var(--surface, #fff)", color: "var(--green, #245c43)", font: "inherit", fontSize: 13,
                  fontWeight: 700, cursor: "pointer",
                }}
              >
                {step.actionLabel}
              </button>
            )}
            {stepIndex > 0 && (
              <button
                type="button"
                onClick={() => moveStep(-1)}
                style={{
                  minHeight: 36, padding: "8px 13px", borderRadius: 8, border: "1px solid var(--line, #d8ded9)",
                  background: "var(--surface, #fff)", color: "var(--ink, #1f2a24)", font: "inherit", fontSize: 13,
                  fontWeight: 600, cursor: "pointer",
                }}
              >
                Back
              </button>
            )}
            <button
              type="button"
              onClick={() => isQuickSwitchStep ? runStepAction() : isLast ? onClose() : moveStep(1)}
              style={{
                minHeight: 36, padding: "8px 14px", borderRadius: 8, border: "1px solid var(--green, #245c43)",
                background: "var(--green, #245c43)", color: "#fff", font: "inherit", fontSize: 13, fontWeight: 700,
                cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 5,
              }}
            >
              {isQuickSwitchStep ? step.actionLabel : isLast ? "Finish" : <>Next <ChevronRight size={14} /></>}
            </button>
          </div>
        </div>
      </div>
    </>,
    document.body,
  );
}

const PENDING_RECOVERY_STORAGE_KEY = "clockbook_pending_forgotten_recovery";
const PENDING_AWAY_STORAGE_KEY = "clockbook_pending_away_alert";
const PENDING_MEETING_STORAGE_KEY = "clockbook_pending_meeting_alert";

function readSessionJson(key) {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch (_) {
    return null;
  }
}

function writeSessionJson(key, value) {
  try {
    if (value == null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch (_) {
    // Session storage can be unavailable in hardened/private browser contexts.
  }
}

export default function App() {
  const pendingRecoveryOnLoadRef = useRef(readSessionJson(PENDING_RECOVERY_STORAGE_KEY));
  const pendingRecoveryOnLoad = pendingRecoveryOnLoadRef.current;
  const [authState, setAuthState] = useState("loading"); // loading | claim | login | invite | ready
  const [invitationToken, setInvitationToken] = useState(() => {
    try { return new URLSearchParams(window.location.search).get("invite") || ""; } catch (_) { return ""; }
  });
  const [unclaimedMembers, setUnclaimedMembers] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  const [workspaces, setWorkspaces] = useState([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState("");
  const [integrationStatus, setIntegrationStatus] = useState({ karbon_connected: false, calamari_connected: false });
  const [dataLoading, setDataLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [members, setMembers] = useState([]);
  const [clients, setClients] = useState([]);
  const [bankAccounts, setBankAccounts] = useState([]);
  const [roles, setRoles] = useState([]);
  const [taskTypes, setTaskTypes] = useState([]);
  const [trackedMetrics, setTrackedMetrics] = useState([]);
  const [learningCategories, setLearningCategories] = useState([]);
  const [pods, setPods] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [tasks, setTasks] = useState([]);
  const tasksRef = useRef([]);
  const currentUserRef = useRef(null);
  const [timerActionPending, setTimerActionPending] = useState(null);
  const timerActionPendingRef = useRef(null);
  const [view, setView] = useState("dashboard");
  const [navigationReady, setNavigationReady] = useState(false);
  const personalUtilisation = usePersonalUtilisation(authState === "ready" ? currentUser?.id : null, view === "dashboard");
  const [superAdminViewMode, setSuperAdminViewMode] = useState(() => {
    try {
      const saved = localStorage.getItem("clockbook_super_admin_view_mode");
      return ["member", "admin", "super_admin"].includes(saved) ? saved : "super_admin";
    } catch (err) {
      return "super_admin";
    }
  });
  const [showDemoModeControls, setShowDemoModeControls] = useState(() => {
    try {
      return localStorage.getItem("clockbook_super_admin_demo_controls_visible") !== "false";
    } catch (err) {
      return true;
    }
  });
  const [demoAdminPermissionsByWorkspace, setDemoAdminPermissionsByWorkspace] = useState(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem("clockbook_super_admin_demo_permissions") || "{}");
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (err) {
      return {};
    }
  });
  const [now, setNow] = useState(Date.now());
  const [toast, setToast] = useState(null);
  const [showNewTask, setShowNewTask] = useState(false);
  const [karbonFormPreview, setKarbonFormPreview] = useState(null);
  const [karbonClientSetup, setKarbonClientSetup] = useState(null);
  const karbonFormOpenRef = useRef(null);
  const karbonLocalStatusRef = useRef(null);
  const karbonFormActionRef = useRef(null);
  const karbonControlsRef = useRef(null);
  const karbonFormSubmitBusyRef = useRef(false);
  const [birthdayPreview, setBirthdayPreview] = useState(false);
  const [seasonalPreview, setSeasonalPreview] = useState(null);
  const [showForgottenRecovery, setShowForgottenRecovery] = useState(() => Number(pendingRecoveryOnLoad?.gapMs) > 0);
  const [showForgottenRecoveryPreview, setShowForgottenRecoveryPreview] = useState(false);
  const [showAdHocMeeting, setShowAdHocMeeting] = useState(false);
  const [showQuickMeeting, setShowQuickMeeting] = useState(false);
  const [showManualHelp, setShowManualHelp] = useState(false);
  const [showLearningDevelopmentTask, setShowLearningDevelopmentTask] = useState(false);
  const [completingTask, setCompletingTask] = useState(null);
  const [startCountPrompt, setStartCountPrompt] = useState(null);
  const [showAddMember, setShowAddMember] = useState(false);
  const [showManualAddMember, setShowManualAddMember] = useState(false);
  const [invitationRefreshKey, setInvitationRefreshKey] = useState(0);
  const [sleepAlert, setSleepAlert] = useState(() => readSessionJson(PENDING_AWAY_STORAGE_KEY));
  // Keep an immediate mirror of the away-alert state for action guards. React state updates are
  // asynchronous, so the Resume button must be able to clear the guard synchronously before
  // asking ClockBook to restart the paused task.
  const sleepAlertRef = useRef(sleepAlert);
  const postAwayStartTaskRef = useRef(null);
  const [meetingAlert, setMeetingAlert] = useState(() => {
    const saved = readSessionJson(PENDING_MEETING_STORAGE_KEY);
    if (!saved) return null;
    // Meeting prompts are time-sensitive. Keep them through refresh/redeploy, but never
    // resurrect a stale meeting prompt hours later in the same browser session.
    if (meetingReminderExpired(saved)) {
      writeSessionJson(PENDING_MEETING_STORAGE_KEY, null);
      return null;
    }
    return saved;
  });
  const [meetingTrackPrompt, setMeetingTrackPrompt] = useState(null);
  const [alertsBannerDismissed, setAlertsBannerDismissed] = useState(false);
  const [showGuidedTour, setShowGuidedTour] = useState(false);
  const [quickSwitchSetupRequest, setQuickSwitchSetupRequest] = useState(0);
  const [duplicateTabBlocked, setDuplicateTabBlocked] = useState(false);
  const [localInstanceLeaseEpoch, setLocalInstanceLeaseEpoch] = useState(0);
  const localTabIdRef = useRef("");
  if (!localTabIdRef.current) {
    const storageKey = "clockbook-local-tab-id";
    let previousId = "";
    let isReload = false;
    try { previousId = sessionStorage.getItem(storageKey) || ""; } catch (_) {}
    try {
      const navigation = performance.getEntriesByType?.("navigation")?.[0];
      isReload = navigation?.type === "reload";
    } catch (_) {}
    // A real reload is still the same browser tab, so keep its local lease identity.
    // A duplicated/new tab gets a fresh id even if the browser copied sessionStorage,
    // preserving the one-active-window rule without falsely blocking ordinary refreshes.
    const tabId = isReload && previousId
      ? previousId
      : (globalThis.crypto?.randomUUID?.() || `tab_${Date.now()}_${Math.random().toString(36).slice(2)}`);
    try { sessionStorage.setItem(storageKey, tabId); } catch (_) {}
    localTabIdRef.current = tabId;
  }
  const localLeaseKeyRef = useRef("");
  const karbonPilotBridgeRef = useRef(null);
  const tourAutoOpenedForRef = useRef(null);

  // Every timestamp actually saved comes from the server, so what gets recorded is always
  // accurate regardless of this computer's own clock. But the live ticking display for a
  // running task has to compare a server timestamp against this browser's own idea of "now",
  // and if the two clocks disagree, that shows up as a sudden jump the moment a timer
  // resumes. This measures the gap once and folds it into every tick so the live number
  // stays honest even when the computer's clock is wrong.
  const clockOffsetRef = useRef(0);

  useEffect(() => {
    (async () => {
      try {
        const before = Date.now();
        const { now: serverNow } = await api.getServerTime();
        const after = Date.now();
        const roundTripEstimate = (after - before) / 2;
        clockOffsetRef.current = new Date(serverNow).getTime() + roundTripEstimate - after;
      } catch (err) {
        // if this fails, the live display just falls back to trusting this computer's own clock
      }
    })();
  }, []);

  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now() + clockOffsetRef.current), 1000);
    return () => clearInterval(iv);
  }, []);

  useEffect(() => { tasksRef.current = tasks; }, [tasks]);
  useEffect(() => { currentUserRef.current = currentUser; }, [currentUser]);

  useEffect(() => {
    if (authState !== "ready" || dataLoading || !currentUser) return;
    if (currentUser.staff_tour_completed) return;
    if (tourAutoOpenedForRef.current === currentUser.id) return;
    tourAutoOpenedForRef.current = currentUser.id;
    setView("dashboard");
    setShowGuidedTour(true);
  }, [authState, dataLoading, currentUser]);

  async function closeGuidedTour() {
    setShowNewTask(false);
    setShowGuidedTour(false);
    if (!currentUser || currentUser.staff_tour_completed) return;
    try {
      const updated = await api.setStaffTourCompleted(true);
      setCurrentUser(updated);
      setMembers((prev) => prev.map((m) => m.id === updated.id ? updated : m));
    } catch (err) {
      showToast("Tour closed, but ClockBook could not save that preference. It may appear again next login.", true);
    }
  }

  function openQuickSwitchFromTour() {
    // Complete the existing tour, then open the same setup modal as the top-bar button.
    closeGuidedTour();
    setQuickSwitchSetupRequest(value => value + 1);
  }

  function restartGuidedTour() {
    setShowNewTask(false);
    setView("dashboard");
    setShowGuidedTour(true);
  }

  // Ctrl+Shift+M opens the same Quick Meeting creator that is available in the top bar
  // and Calendar page. It is ignored while typing, just like the existing Ctrl+M shortcut.
  useEffect(() => {
    if (authState !== "ready" || !currentUser) return;
    function handleQuickMeetingShortcut(e) {
      if (e.repeat || !e.ctrlKey || !e.shiftKey || e.altKey || e.metaKey || e.key.toLowerCase() !== "m") return;
      const target = e.target;
      const tag = target && target.tagName ? target.tagName.toLowerCase() : "";
      if (tag === "input" || tag === "textarea" || tag === "select" || (target && target.isContentEditable)) return;
      e.preventDefault();
      setShowQuickMeeting(true);
    }
    window.addEventListener("keydown", handleQuickMeetingShortcut);
    return () => window.removeEventListener("keydown", handleQuickMeetingShortcut);
  }, [authState, currentUser]);

  // Ctrl+M is intentionally scoped to the Clockbook page. It is only handled while this
  // app has focus, never globally at the OS level, and never while the person is typing in
  // an input, select, textarea, or editable field. The normal start-task endpoint still
  // enforces one running timer, so an existing task is paused before this meeting starts.
  useEffect(() => {
    if (authState !== "ready" || !currentUser) return;
    function handleShortcut(e) {
      if (e.repeat || !e.ctrlKey || e.shiftKey || e.altKey || e.metaKey || e.key.toLowerCase() !== "m") return;
      const target = e.target;
      const tag = target && target.tagName ? target.tagName.toLowerCase() : "";
      if (tag === "input" || tag === "textarea" || tag === "select" || (target && target.isContentEditable)) return;
      e.preventDefault();
      const alreadyMeeting = tasks.some((t) => t.owner_id === currentUser.id && t.status === "running" && t.task_type === "Non-billable: Colleague Meeting");
      if (alreadyMeeting) {
        showToast("An ad hoc meeting is already running");
        return;
      }
      startAdHocMeeting(null);
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [authState, currentUser, tasks]);

  const showToast = useCallback((msg, isError) => {
    setToast({ msg, isError: !!isError });
    setTimeout(() => setToast(null), 3600);
  }, []);

  // Action-required alerts survive an ordinary refresh/redeploy in this tab until the
  // person explicitly resolves them. Transient success/error toasts intentionally do not.
  useEffect(() => {
    sleepAlertRef.current = sleepAlert;
    writeSessionJson(PENDING_AWAY_STORAGE_KEY, sleepAlert);
  }, [sleepAlert]);

  useEffect(() => {
    writeSessionJson(PENDING_MEETING_STORAGE_KEY, meetingAlert);
  }, [meetingAlert]);

  function clearAwayAlert() {
    // Clear the synchronous guard first. The React render that opened the modal still has the old
    // sleepAlert value until the next render, and using that stale value made Resume immediately
    // reject itself with "Resolve the time-away check".
    sleepAlertRef.current = null;
    writeSessionJson(PENDING_AWAY_STORAGE_KEY, null);
    setSleepAlert(null);
    // If recovered time was saved while an away check was still waiting, defer the normal
    // "continue from now" start until that away check is resolved. This avoids showing an
    // error after a successful recovery and prevents a timer from starting behind the modal.
    const pendingStart = postAwayStartTaskRef.current;
    postAwayStartTaskRef.current = null;
    if (pendingStart) setTimeout(() => requestStart(pendingStart), 0);
  }

  function clearMeetingAlert() {
    writeSessionJson(PENDING_MEETING_STORAGE_KEY, null);
    setMeetingAlert(null);
  }

  // Checks for a saved login on load. If it is missing or no longer valid, this finds out
  // whether the workspace already has passwords set up (show the login screen) or is being
  // upgraded from the old passwordless version (show the one time claim screen instead).
  useEffect(() => {
    (async () => {
      if (invitationToken) {
        setAuthState("invite");
        return;
      }
      const token = getToken();
      if (token) {
        try {
          const me = await api.getMe();
          setCurrentUser(me);
          setAuthState("ready");
          return;
        } catch (err) {
          clearToken();
        }
      }
      try {
        const status = await api.getAuthStatus();
        if (status.setup_needed) {
          setUnclaimedMembers(status.unclaimed);
          setAuthState("claim");
        } else {
          setAuthState("login");
        }
      } catch (err) {
        setAuthState("login");
      }
    })();
  }, [invitationToken]);

  // The login token intentionally lives only for the browser session; there is no
  // inactivity timeout. If the server explicitly revokes it after a security-sensitive
  // account change (password reset, role change, deletion), move back to Login cleanly.
  useEffect(() => {
    function handleSessionRevoked() {
      clearMeetingAlert();
      setMeetingTrackPrompt(null);
      clearNavigation();
      setView("dashboard");
      setNavigationReady(false);
      clearToken();
      setCurrentUser(null);
      setWorkspaces([]);
      setActiveWorkspaceId("");
      setIntegrationStatus({ karbon_connected: false, calamari_connected: false });
      setMembers([]);
      setClients([]);
      setTemplates([]);
      setTasks([]);
      setPods([]);
      setDataLoading(true);
      setAuthState("login");
    }
    window.addEventListener("clockbook-session-revoked", handleSessionRevoked);
    return () => window.removeEventListener("clockbook-session-revoked", handleSessionRevoked);
  }, []);

  async function acceptInvitation(result) {
    clearNavigation();
    setView("dashboard");
    setNavigationReady(false);
    setToken(result.token);
    setCurrentUser(result.member);
    setInvitationToken("");
    try { window.history.replaceState({}, "", window.location.pathname); } catch (_) {}
    setDataLoading(true);
    setAuthState("ready");
  }

  const loadWorkspaces = useCallback(async () => {
    try {
      const result = await api.getWorkspaces();
      setWorkspaces(result?.workspaces || []);
      setActiveWorkspaceId(result?.active_tenant_id || "");
      return result;
    } catch (err) {
      setWorkspaces([]);
      setActiveWorkspaceId("");
      return null;
    }
  }, []);

  const loadIntegrationStatus = useCallback(async () => {
    const token = getToken();
    try {
      const result = await api.getIntegrationStatus();
      if (token !== getToken()) return null;
      setIntegrationStatus({ loaded: true, karbon_connected: !!result?.karbon_connected, calamari_connected: !!result?.calamari_connected, karbon_planner_enabled: !!result?.karbon_planner_enabled, karbon_submit_close: !!result?.karbon_submit_close, mcp_proposals_available: result?.mcp_proposals_available === true });
      return result;
    } catch (_) {
      if (token === getToken()) setIntegrationStatus({ loaded: true, karbon_connected: false, calamari_connected: false });
      return null;
    }
  }, []);

  async function switchWorkspace(tenantId) {
    if (!tenantId || tenantId === activeWorkspaceId) return;
    if (myRunningTask) {
      showToast("Pause or complete your running timer before switching workspace.", true);
      return;
    }
    try {
      // This countdown belongs to the workspace the user is actively working in. A deliberate
      // workspace switch starts fresh; refreshes and redeploys within the same workspace keep it.
      clearNoTrackCountdownStart();
      const result = await api.switchWorkspace(tenantId);
      clearMeetingAlert();
      setMeetingTrackPrompt(null);
      quickSwitch.disconnect();
      clearNavigation();
      setToken(result.token);
      // Reloading after a workspace switch deliberately clears all tenant-owned UI state,
      // cached integration state and open modals before loading the target workspace.
      window.location.reload();
    } catch (err) {
      showToast(err.message || "Could not switch workspace", true);
    }
  }

  async function workspaceCreated() {
    await loadWorkspaces();
  }

  const loadAll = useCallback(async () => {
    try {
      const [m, c, t, tk, b, r, tt, tm, lc] = await Promise.all([
        api.getMembers(), api.getClients(), api.getTemplates(), api.getTasks(), api.getBankAccounts(),
        api.getRoles(), api.getTaskTypes(), api.getTrackedMetrics(), api.getLearningCategories(),
      ]);
      setMembers(m);
      setClients(c);
      setTemplates(t);
      setTasks(tk);
      setBankAccounts(b);
      setRoles(r);
      setTaskTypes(tt);
      setTrackedMetrics(tm);
      setLearningCategories(lc);
      setLoadError("");
      try {
        setPods(await api.getPods());
      } catch (err) {
        setPods([]); // staff cannot see this list at all, that is expected, not an error
      }
    } catch (err) {
      setLoadError(err.message || "Could not reach the server");
    }
  }, []);

  useEffect(() => {
    if (authState !== "ready") return;
    loadWorkspaces();
    loadIntegrationStatus();
  }, [authState, loadWorkspaces, loadIntegrationStatus]);

  // Same-browser guard: a fresh local lease prevents two tabs for the same user from
  // controlling ClockBook at once. The backend session heartbeat below covers other browsers
  // and devices; this local guard handles duplicated tabs that may initially share sessionStorage.
  useEffect(() => {
    if (authState !== "ready" || !currentUser?.email) return;
    const leaseKey = `clockbook-active-window::${String(currentUser.email).trim().toLowerCase()}`;
    localLeaseKeyRef.current = leaseKey;
    const tabId = localTabIdRef.current;
    let stopped = false;

    const readLease = () => {
      try { return JSON.parse(localStorage.getItem(leaseKey) || "null"); } catch (_) { return null; }
    };
    const writeLease = () => {
      try { localStorage.setItem(leaseKey, JSON.stringify({ tabId, expiresAt: Date.now() + 12000 })); } catch (_) {}
    };
    const current = readLease();
    if (current?.tabId && current.tabId !== tabId && Number(current.expiresAt || 0) > Date.now()) {
      setDuplicateTabBlocked(true);
    } else {
      setDuplicateTabBlocked(false);
      writeLease();
    }

    const iv = setInterval(() => {
      if (stopped || duplicateTabBlocked) return;
      const lease = readLease();
      if (lease?.tabId && lease.tabId !== tabId && Number(lease.expiresAt || 0) > Date.now()) {
        setDuplicateTabBlocked(true);
        return;
      }
      writeLease();
    }, 4000);
    const onStorage = (event) => {
      if (event.key !== leaseKey || !event.newValue) return;
      try {
        const lease = JSON.parse(event.newValue);
        if (lease?.tabId && lease.tabId !== tabId && Number(lease.expiresAt || 0) > Date.now()) setDuplicateTabBlocked(true);
      } catch (_) {}
    };
    window.addEventListener("storage", onStorage);
    return () => {
      stopped = true;
      clearInterval(iv);
      window.removeEventListener("storage", onStorage);
      try {
        const lease = readLease();
        if (lease?.tabId === tabId) localStorage.removeItem(leaseKey);
      } catch (_) {}
    };
  }, [authState, currentUser?.email, localInstanceLeaseEpoch, duplicateTabBlocked]);

  // Server-side heartbeat makes a second browser/device sign-in conflict while this instance
  // is genuinely alive. If the browser crashes or the laptop sleeps, the lease naturally
  // becomes stale after a few minutes and the user can sign in again without being trapped.
  useEffect(() => {
    if (authState !== "ready" || !currentUser || duplicateTabBlocked) return;
    let cancelled = false;
    const send = async () => {
      try {
        await api.sendInstanceHeartbeat();
        // Reconnect only on the existing successful heartbeat; never create another heartbeat.
        if (!cancelled) {
          karbonPilotBridgeRef.current?.connectIfNeeded();
          karbonPilotBridgeRef.current?.publishControls();
        }
      } catch (_) { /* normal auth handling deals with revoked sessions */ }
    };
    send();
    const iv = setInterval(() => { if (!cancelled) send(); }, 30000);
    return () => { cancelled = true; clearInterval(iv); };
  }, [authState, currentUser?.id, duplicateTabBlocked]);

  // Passive, best-effort browser health observations for the restricted diagnostics report.
  // Never request permissions here and never affect task, Away or recovery behaviour.
  useEffect(() => {
    if (authState !== "ready" || !currentUser || duplicateTabBlocked) return;
    let cancelled = false;
    const storageKey = `clockbook_diagnostic_permission_status:${currentUser.tenant_id}:${currentUser.id}`;
    let last = {};
    try { last = JSON.parse(sessionStorage.getItem(storageKey) || "{}"); } catch (_) { last = {}; }
    const inspect = async () => {
      if (cancelled) return;
      const statuses = { notification: typeof Notification === "undefined" ? "unavailable" : Notification.permission };
      try {
        statuses.device_use = ("IdleDetector" in window && navigator.permissions?.query)
          ? (await navigator.permissions.query({ name: "idle-detection" })).state : "unavailable";
      } catch (_) { statuses.device_use = "unknown"; }
      for (const [permission, state] of Object.entries(statuses)) {
        if (cancelled) return;
        const previous = last[permission];
        if (previous === state) continue;
        last[permission] = state;
        try { sessionStorage.setItem(storageKey, JSON.stringify(last)); } catch (_) {}
        try { await api.sendConnectionObservation(previous === undefined ? "permission_observed" : "permission_changed",
          { permission, from: previous || "unknown", to: state }); } catch (_) { /* diagnostics cannot disrupt ClockBook */ }
      }
    };
    inspect();
    const timer = setInterval(inspect, 60000);
    const onVisible = () => { if (!document.hidden) inspect(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { cancelled = true; clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [authState, currentUser?.id, duplicateTabBlocked]);

  // Silent presence heartbeat for the Daily start activity report. This is deliberately
  // independent of timer, lock/sleep and notification logic. A missing signal for 3+ hours
  // can be shown to Super Admins as an inferred laptop/browser-off time.
  useEffect(() => {
    if (authState !== "ready" || !currentUser) return;
    let cancelled = false;
    const send = async () => {
      try { await api.sendPresenceHeartbeat(); } catch (_) { /* report-only signal; never interrupt the user */ }
    };
    send();
    const iv = setInterval(() => { if (!cancelled) send(); }, 5 * 60 * 1000);
    return () => { cancelled = true; clearInterval(iv); };
  }, [authState, currentUser?.id]);

  useEffect(() => {
    if (authState !== "ready") return;
    (async () => {
      await loadAll();
      setDataLoading(false);
    })();
  }, [authState, loadAll]);

  async function handleLogin(email, password, takeover = false) {
    const res = await api.login(email, password, takeover);
    clearNavigation();
    setView("dashboard");
    setNavigationReady(false);
    setToken(res.token);
    setCurrentUser(res.member);
    setAuthState("ready");
  }

  async function handleClaim({ memberId, name, email, password }) {
    const res = await api.claimAccount({ member_id: memberId, name, email, password });
    clearNavigation();
    setView("dashboard");
    setNavigationReady(false);
    setToken(res.token);
    setCurrentUser(res.member);
    setAuthState("ready");
  }

  async function handleLogout() {
    quickSwitch.disconnect();
    // api.logout captures the current token synchronously before sending the
    // request. Clear our local token immediately, so a concurrent background
    // request returning 401 after the server deletes the session cannot be
    // mistaken for an unexpected security revocation and forget Quick Switch.
    const logoutRequest = api.logout();
    clearToken();
    setAuthState("loading");
    try {
      await logoutRequest;
    } catch (err) {
      // proceed with a local logout even if the server call fails
    }
    clearNavigation();
    setView("dashboard");
    setNavigationReady(false);
    writeSessionJson(PENDING_RECOVERY_STORAGE_KEY, null);
    writeSessionJson(PENDING_AWAY_STORAGE_KEY, null);
    clearMeetingAlert();
    setMeetingTrackPrompt(null);
    try {
      sessionStorage.removeItem(NO_TRACK_PENDING_KEY);
      clearNoTrackCountdownStart();
    } catch (_) {}
    setCurrentUser(null);
    setWorkspaces([]);
    setActiveWorkspaceId("");
    setIntegrationStatus({ karbon_connected: false, calamari_connected: false });
    setMembers([]);
    setClients([]);
    setTemplates([]);
    setTasks([]);
    setPods([]);
    setDataLoading(true);
    setAuthState("login");
  }

  // Keeps the dashboard in step with teammates working at the same time
  useEffect(() => {
    const iv = setInterval(async () => {
      const token = getToken();
      if (!token) return;
      try {
        const tk = await api.getTasks();
        if (token === getToken()) setTasks(tk);
      } catch (err) {
        // a missed refresh is not worth interrupting the user, it will retry on the next tick
      }
    }, 8000);
    return () => clearInterval(iv);
  }, []);

  // Diagnostic only: preserve the exact browser-side task/segment snapshot when the browser's
  // Tracked today calculation differs from the server. Nothing here changes timer state.
  useEffect(() => {
    if (authState !== "ready") return undefined;
    let cancelled = false;
    const capture = async () => {
      if (cancelled || document.hidden) return;
      const member = currentUserRef.current;
      if (!member?.id || !member?.timezone_name) return;
      const capturedMs = Date.now() + clockOffsetRef.current;
      const payload = buildTrackedTotalBrowserSnapshot(tasksRef.current, member, capturedMs);
      if (!payload) return;
      try {
        await api.sendTrackedTotalDiagnostic(payload);
      } catch (_) {
        // Diagnostics are intentionally silent and must never interrupt time tracking.
      }
    };
    const first = window.setTimeout(capture, 15000);
    const iv = window.setInterval(capture, 60000);
    return () => {
      cancelled = true;
      window.clearTimeout(first);
      window.clearInterval(iv);
    };
  }, [authState, activeWorkspaceId]);

  const myRunningTask = currentUser ? tasks.find((t) => t.owner_id === currentUser.id && t.status === "running") : null;

  function lastActivityTime(task) {
    if (!task.segments || task.segments.length === 0) return 0;
    const last = task.segments[task.segments.length - 1];
    return new Date(last.end || last.start).getTime();
  }

  const myMostRecentPaused = (() => {
    if (!currentUser) return null;
    const paused = tasks.filter((t) => t.owner_id === currentUser.id && t.status === "paused");
    if (paused.length === 0) return null;
    return paused.reduce((a, b) => (lastActivityTime(a) > lastActivityTime(b) ? a : b));
  })();

  // The header pins whichever task the person was last active on, running or paused, so
  // pausing does not make it disappear, it only gets replaced once another task starts.
  const myPinnedTask = myRunningTask || myMostRecentPaused;
  const realIsSuperAdmin = currentUser?.role === "super_admin";
  const effectiveRole = realIsSuperAdmin ? superAdminViewMode : currentUser?.role;
  const demoPermissionWorkspaceKey = activeWorkspaceId || "__default__";
  const demoAdminPermissions = Array.isArray(demoAdminPermissionsByWorkspace[demoPermissionWorkspaceKey])
    ? demoAdminPermissionsByWorkspace[demoPermissionWorkspaceKey]
    : [];
  const effectiveCurrentUser = currentUser ? {
    ...currentUser,
    role: effectiveRole,
    ...(realIsSuperAdmin && effectiveRole === "admin" ? {
      additional_permissions: demoAdminPermissions,
      can_view_leave_capacity_insights: demoAdminPermissions.includes(ACCESS_PERMISSION.INSIGHTS_LEAVE_CAPACITY),
    } : {}),
  } : null;
  const isAdmin = effectiveCurrentUser ? isAdminRole(effectiveCurrentUser.role) : false;
  const effectiveIsSuperAdmin = effectiveCurrentUser?.role === "super_admin";
  const collaborationMembers = realIsSuperAdmin && !effectiveIsSuperAdmin
    ? members.filter(m => m.role !== "super_admin" || m.id === currentUser.id).map(m => m.id === currentUser.id ? effectiveCurrentUser : m)
    : members;
  const staffUtilisationHistory = useStaffUtilisationHistory(currentUser?.id, activeWorkspaceId, authState === "ready" && isAdmin && hasAdditionalPermission(effectiveCurrentUser, ACCESS_PERMISSION.MANAGE_UTILISATION), view === "staff", realIsSuperAdmin && effectiveRole === "admin", effectiveCurrentUser?.pod_id);
  const allowedReportModes = reportModesForMember(effectiveCurrentUser);
  const canViewReports = allowedReportModes.length > 0;
  const canManageWorkSchedules = !!activeWorkspaceId && isAdmin && hasAdditionalPermission(effectiveCurrentUser, ACCESS_PERMISSION.MANAGE_WORK_SCHEDULES);
  const pageScope = navigationScope(currentUser, activeWorkspaceId);
  const navigationPermissions = {isAdmin, alwaysShowSettings:realIsSuperAdmin, canViewReports, canManageWorkSchedules, karbonConnected:integrationStatus.karbon_connected};
  const viewAllowed = allowedNavigationPage(view, navigationPermissions);
  // Restore after both authentication and integration access are known. Avoid flashing Dashboard.
  useEffect(() => {
    if (authState !== "ready" || !currentUser || dataLoading || !integrationStatus.loaded || navigationReady) return;
    const saved = readNavigation(pageScope).page;
    setView(currentUser.staff_tour_completed && allowedNavigationPage(saved, navigationPermissions) ? saved : "dashboard");
    setNavigationReady(true);
  }, [authState, currentUser, dataLoading, integrationStatus.loaded, pageScope, navigationReady, isAdmin, realIsSuperAdmin, canViewReports, canManageWorkSchedules, integrationStatus.karbon_connected]);
  useEffect(() => {
    if (authState !== "ready" || !navigationReady || !integrationStatus.loaded || !pageScope) return;
    if (!viewAllowed) { setView("dashboard"); return; }
    saveNavigation(pageScope, {page:view});
  }, [authState, navigationReady, integrationStatus.loaded, pageScope, view, viewAllowed]);
  const canSeeSuperAdmins = hasAdditionalPermission(effectiveCurrentUser, ACCESS_PERMISSION.MANAGE_SUPER_ADMINS);
  const reportMembers = effectiveCurrentUser?.role === "admin"
    ? members.filter((m) => (canSeeSuperAdmins || m.role !== "super_admin") && (m.role === "super_admin" || !effectiveCurrentUser?.pod_id || m.pod_id === effectiveCurrentUser.pod_id))
    : members;

  function changeSuperAdminViewMode(mode) {
    if (!realIsSuperAdmin || !["member", "admin", "super_admin"].includes(mode)) return;
    setSuperAdminViewMode(mode);
    try { localStorage.setItem("clockbook_super_admin_view_mode", mode); } catch (err) {}
    if (mode !== "super_admin" && view === "reports") setView("dashboard");
    if (mode === "member" && view === "planner") setView("dashboard");
  }

  function changeDemoAdminPermissions(permissions) {
    if (!realIsSuperAdmin) return;
    const unique = Array.from(new Set((Array.isArray(permissions) ? permissions : []).filter(Boolean)));
    setDemoAdminPermissionsByWorkspace((current) => {
      const next = { ...current, [demoPermissionWorkspaceKey]: unique };
      try { localStorage.setItem("clockbook_super_admin_demo_permissions", JSON.stringify(next)); } catch (err) {}
      return next;
    });
  }

  function toggleSuperAdminDemoControls() {
    if (!realIsSuperAdmin) return;
    setShowDemoModeControls((visible) => {
      const next = !visible;
      try { localStorage.setItem("clockbook_super_admin_demo_controls_visible", next ? "true" : "false"); } catch (err) {}
      return next;
    });
  }

  // Watches for this computer actually going to sleep or having its screen locked, and
  // pauses any running timer the moment it is detected rather than waiting to ask, since by
  // the time someone is back at their desk to answer a prompt the point of catching it
  // immediately is already lost. Deliberately does NOT react to switching tabs or apps,
  // since normal work involves moving between Clockbook, Excel, Xero, and email constantly,
  // and treating every one of those switches as "away" would pause people far too often.
  // Two signals are combined:
  //  1. A heartbeat gap: if far more time passed than expected between checks, the process
  //     itself was suspended, which happens during actual system sleep.
  //  2. The Idle Detection API: reports the OS screen lock state directly, but only on
  //     Chrome and Edge, and needs a one time permission grant, and only reports after the
  //     screen has been locked for at least a minute.
  const runningTaskRef = useRef(null);
  useEffect(() => { runningTaskRef.current = myRunningTask || null; }, [myRunningTask]);
  const workArrangementRef = useRef(currentUser?.work_arrangement || "office");
  useEffect(() => { workArrangementRef.current = currentUser?.work_arrangement || "office"; }, [currentUser?.work_arrangement]);

  const lastAlertRef = useRef(0);
  const SLEEP_THRESHOLD_MS = 60000;

  // Only pause the segment observed at detection; a delayed request must not pause
  // a newly resumed timer. Keep the server's timestamp validation intact.
  async function pauseTaskAt(task, atMs) {
    const segment = task.segments?.[task.segments.length - 1];
    if (!segment?.start || segment.end) return false;
    try {
      const updated = await api.pauseTaskForInactivity(task.id, new Date(atMs + clockOffsetRef.current).toISOString(), segment.start);
      mergeTask(updated);
      return updated.status === "paused";
    } catch (err) {
      console.warn("[timer-diagnostic] Inactivity pause not confirmed", err);
      return false;
    }
  }

  function warnUnconfirmedInactivityPause() {
    showToast("ClockBook could not confirm the automatic timer pause. Check your timer and recorded time.", true);
  }

  async function recordInactivity(kind, startedMs, endedMs, task) {
    try {
      const result = await api.createInactivityEvent(
        kind,
        new Date(startedMs + clockOffsetRef.current).toISOString(),
        new Date(endedMs + clockOffsetRef.current).toISOString(),
        task ? task.id : null,
      );
      return result && result.recorded ? result.id : null;
    } catch (err) {
      // Audit recording must never interfere with the user's timer or away-time recovery flow.
      return null;
    }
  }

  // Shows the same "you were away" popup and notification as before, kept separate from
  // pauseTaskAt so a screen lock can cut the timer off immediately while only bothering the
  // person with this once they are actually back to see it
  function showAwayAlert(task, gapMs, sleepStartMs, inactivityEventId = null, causePhrase = null, source = null) {
    // Remote staff still use the same lock detection, timer pausing, inactivity audit and
    // forgotten-time recovery boundaries as office staff. A screen-lock event never opens
    // the office-style away-classification modal for them. If a timer was running, though,
    // keep the one operational browser notification that tells them ClockBook paused it.
    // With no running timer the screen-lock event stays completely silent.
    if (source === "screen_locked" && workArrangementRef.current === "remote") {
      if (task) {
        const pausedMessage = `Your timer for ${task.client_name}: ${task.name} was paused while you were away.`;
        // Always surface an in-app operational notice when ClockBook itself paused a remote
        // user's running timer. Browser/Windows notifications are permission-dependent, so
        // relying on them alone can make the pause look silent even though it happened.
        // This is deliberately only a toast: remote staff still never receive the office
        // away-classification modal for screen locks.
        showToast(pausedMessage);
        setTimeout(() => {
          if ("Notification" in window && Notification.permission === "granted") {
            try {
              const n = new Notification("Clockbook", {
                body: pausedMessage,
                tag: "clockbook-sleep-alert",
                requireInteraction: true,
              });
              n.onclick = () => window.focus();
            } catch (e) {
              // Some platforms restrict the Notification constructor, safe to ignore
            }
          }
        }, 2000);
      }
      return;
    }
    const alert = { task: task || null, gapMs, sleepStartMs, inactivityEventId, ...(causePhrase ? { causePhrase } : {}), ...(source ? { source } : {}) };
    sleepAlertRef.current = alert;
    writeSessionJson(PENDING_AWAY_STORAGE_KEY, alert);
    setSleepAlert(alert);
    // Firing this the instant the screen unlocks seems to land it in a window where Windows
    // delivers it straight to the notification center with no visible toast. Waiting a
    // couple of seconds is an attempt to land just outside that window instead, this is an
    // experiment, not a guaranteed fix, since it depends on Windows's own internal timing.
    setTimeout(() => {
      if ("Notification" in window && Notification.permission === "granted") {
        try {
          const n = new Notification("Clockbook", {
            body: task
              ? `Your timer for ${task.client_name}: ${task.name} was paused while you were away. Review it when you return.`
              : `ClockBook has a quick time-away check ready for you. Review it when you return.`,
            tag: "clockbook-sleep-alert",
            requireInteraction: true,
          });
          n.onclick = () => window.focus();
        } catch (e) {
          // Some platforms restrict the Notification constructor, safe to ignore
        }
      }
    }, 2000);
  }

  function freezeNoTrackWindow(atMs) {
    const currentAlert = idleNoTrackAlertRef.current;
    if (!currentAlert?.since || currentAlert.until) return;
    const freezeAt = Math.max(currentAlert.since, atMs);
    const completed = noTrackAlertWindows(currentAlert, freezeAt);
    // Store completed active/no-timer slices separately, then park the live slice at the
    // freeze instant. This means the lock/away interval itself can never enter the recovery pot.
    const frozen = { since: freezeAt, until: freezeAt, ...(completed.length ? { windows: completed } : {}) };
    idleNoTrackAlertRef.current = frozen;
    setIdleNoTrackAlert(frozen);
    noTrackHandledRef.current = true;
  }

  function resumeNoTrackWindow(atMs) {
    const currentAlert = idleNoTrackAlertRef.current;
    if (!currentAlert?.since || !currentAlert.until) return;
    const resumeAt = Math.max(Number(atMs) || Date.now(), currentAlert.until);
    const resumed = {
      since: resumeAt,
      ...(Array.isArray(currentAlert.windows) && currentAlert.windows.length ? { windows: currentAlert.windows } : {}),
    };
    idleNoTrackAlertRef.current = resumed;
    setIdleNoTrackAlert(resumed);
    noTrackSinceRef.current = resumeAt;
    noTrackHandledRef.current = true;
  }

  async function reportGap(gapMs, sleepStartMs) {
    if (gapMs < SLEEP_THRESHOLD_MS) return;
    // Once IdleDetector has started successfully it is the sole authority for lock/away
    // periods. A delayed heartbeat callback can run only after unlock, when screenState is
    // already back to "unlocked"; checking isScreenLockedRef at that point is therefore too
    // late and can create a second, broader sleep_gap that reaches backwards into genuine
    // active/no-timer recovery time. The timing-gap detector is strictly a fallback for
    // browsers/sessions where IdleDetector is unavailable, denied or failed to start.
    if (idleDetectorActiveRef.current) return;
    if (Date.now() - lastAlertRef.current < 5000) return; // avoid two fallback detectors firing for the same gap
    lastAlertRef.current = Date.now();
    const task = runningTaskRef.current;
    freezeNoTrackWindow(sleepStartMs);
    const inactivityEventId = await recordInactivity("sleep_gap", sleepStartMs, sleepStartMs + gapMs, task);
    // If a task was running, cut it off exactly when the machine went away. If no task was
    // running, still preserve the same away period so it can be classified as help or ignored.
    const pauseConfirmed = !task || await pauseTaskAt(task, sleepStartMs);
    if (!pauseConfirmed) warnUnconfirmedInactivityPause();
    // The heartbeat fallback has now reached the end of the away interval. If a recovery
    // reminder was active before the gap, resume it here without adding the away duration.
    resumeNoTrackWindow(sleepStartMs + gapMs);
    showAwayAlert(pauseConfirmed ? task : null, gapMs, sleepStartMs, inactivityEventId);
  }

  const wasHiddenSinceLastCheckRef = useRef(false);

  useEffect(() => {
    // This only ever records that the tab went hidden at some point, it never triggers
    // anything by itself, so switching tabs alone still cannot cause a pause on its own
    function handleVisibility() {
      if (document.hidden) wasHiddenSinceLastCheckRef.current = true;
    }
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, []);

  useEffect(() => {
    const HEARTBEAT_MS = 3000;
    let lastTick = Date.now();
    const iv = setInterval(() => {
      const nowTick = Date.now();
      const gap = nowTick - lastTick;
      const sleepStart = lastTick;
      lastTick = nowTick;
      // A tab that is not the visible one gets its timers deliberately throttled by the
      // browser to save power, and that throttling produces the exact same symptom as real
      // sleep, a bigger gap than expected between checks, with nothing actually having
      // happened. There is no length of time a hidden tab can be trusted to prove real
      // sleep, since ordinary work in another tab or app for several minutes produces
      // exactly this same signature, so a gap seen while hidden at any point is never
      // treated as sleep here, no matter how large. Genuine sleep is still caught whenever
      // this tab was the visible one throughout, and screen lock is covered separately by
      // the Idle Detection API below regardless of visibility.
      // Checking document.hidden only at the instant this callback happens to fire is not
      // good enough either, since a delayed callback often finally runs right after someone
      // has already switched back, by which point the tab looks visible again even though it
      // was hidden for the entire gap that caused the false reading. This instead remembers
      // whether the tab was hidden at any point since the last check.
      const wasHidden = wasHiddenSinceLastCheckRef.current || document.hidden;
      if (wasHidden) {
        if (!document.hidden) {
          // Back to visible now. This gap still spans the hidden period, so it is ignored
          // too, only the next one, entirely after this point, can be trusted.
          wasHiddenSinceLastCheckRef.current = false;
        }
        return;
      }
      reportGap(gap, sleepStart);
    }, HEARTBEAT_MS);
    return () => clearInterval(iv);
  }, []);

  const idleDetectorStartedRef = useRef(false);
  const idleDetectorStartingRef = useRef(false);
  const isScreenLockedRef = useRef(false);
  const idleDetectorActiveRef = useRef(false);

  // Availability-only extension bridge: no timer, task, client, or activity commands.
  useEffect(() => {
    if (authState !== "ready" || !currentUser || duplicateTabBlocked || dataLoading || loadError) return;
    const sessionToken = getToken();
    if (!sessionToken) return;
    const localStatus = (leaseMode = "strict") => {
      try {
        if (getToken() !== sessionToken) return "session_changed";
        if (!idleDetectorActiveRef.current) return "monitoring_inactive";
        if (isScreenLockedRef.current) return "screen_locked";
        if (navigator.onLine === false) return "offline";
        if (!checkPilotLocalLease(localStorage, localLeaseKeyRef.current, localTabIdRef.current, leaseMode)) return "local_lease";
        return "ready";
      } catch (_) { return "local_check_failed"; }
    };
    karbonLocalStatusRef.current = localStatus;
    const bridge = createKarbonPilotBridge({
      localStatus,
      openWorkForm: (metadata, workKey, taskContext) => karbonFormOpenRef.current?.(metadata, workKey, taskContext) === true,
      readControls: (...args) => karbonControlsRef.current?.read(...args),
      runControlAction: (...args) => karbonControlsRef.current?.act(...args),
      checkServer: async (workKey) => {
        // Only inspect existing permission; never request permission from the extension.
        const permission = await navigator.permissions?.query({ name: "idle-detection" });
        if (permission?.state !== "granted") return { protocol: 1, available: false, reason: "monitoring_permission" };
        const status = localStatus("preflight");
        if (status !== "ready") return { protocol: 1, available: false, reason: status };
        return workKey ? api.checkKarbonPilotTaskContext(workKey) : api.checkKarbonPilotAvailability();
      },
    });
    karbonPilotBridgeRef.current = bridge;
    bridge.connectIfNeeded();
    const recoverBridge = () => bridge.connectIfNeeded();
    const onBridgeVisible = () => { if (!document.hidden) recoverBridge(); };
    window.addEventListener("online", recoverBridge);
    window.addEventListener("pageshow", recoverBridge);
    document.addEventListener("visibilitychange", onBridgeVisible);
    return () => {
      window.removeEventListener("online", recoverBridge);
      window.removeEventListener("pageshow", recoverBridge);
      document.removeEventListener("visibilitychange", onBridgeVisible);
      bridge.dispose();
      if (karbonLocalStatusRef.current === localStatus) karbonLocalStatusRef.current = null;
      setKarbonFormPreview(null);
      if (karbonPilotBridgeRef.current === bridge) karbonPilotBridgeRef.current = null;
    };
  }, [authState, currentUser?.id, activeWorkspaceId, duplicateTabBlocked, dataLoading, loadError]);


  async function enableIdleDetection({ allowPermissionPrompt = false } = {}) {
    // Chrome only allows IdleDetector.requestPermission() from a genuine user gesture.
    // Automatic restore after refresh must therefore check the existing permission without
    // trying to prompt. Start Timer / Enable Alerts may prompt because those calls come from
    // a user click.
    if (idleDetectorStartedRef.current || idleDetectorStartingRef.current) return;
    if (!("IdleDetector" in window)) return; // Not supported outside Chrome and Edge
    idleDetectorStartingRef.current = true;
    try {
      let permission;
      if (allowPermissionPrompt) {
        // Keep this request on the user-action path. Do not call it from effects/page restore.
        permission = await window.IdleDetector.requestPermission();
      } else {
        // A restored running timer may start lock detection automatically only when permission
        // was already granted. Never trigger a permission prompt from this background path.
        let permissionState = "prompt";
        try {
          const status = await navigator.permissions.query({ name: "idle-detection" });
          permissionState = status.state;
        } catch (permissionErr) {
          console.warn("[idle-detection] Could not read existing permission state.", permissionErr);
          idleDetectorActiveRef.current = false;
          return;
        }
        if (permissionState !== "granted") {
          idleDetectorActiveRef.current = false;
          return;
        }
        permission = "granted";
      }

      if (permission !== "granted") {
        idleDetectorActiveRef.current = false;
        return;
      }
      const controller = new AbortController();
      const detector = new window.IdleDetector();
      let lockedSince = null;
      let lockedTask = null;
      let lockPausePromise = null;
      detector.addEventListener("change", async () => {
        // Mirrors the OS-reported lock state into a shared ref, purely additive, read
        // elsewhere (the no-track countdown) as a more reliable signal than inferring sleep
        // from JS timing, since this reflects the real lock state even if this tab itself
        // was throttled or frozen in the background rather than the machine actually sleeping
        isScreenLockedRef.current = detector.screenState === "locked";
        if (detector.screenState === "locked") {
          // Chrome fires this event again partway through the same lock once userState
          // separately shifts to idle, even though screenState is still just "locked". If a
          // lock is already being tracked, this later firing must be ignored, otherwise it
          // overwrites the correctly captured task with whatever is running now, which by
          // then is nothing, since the pause already happened on the first firing.
          if (lockedSince) return;
          // Pausing here, the moment the lock is detected, rather than waiting for the
          // person to come back and unlock, means the dashboard is accurate for anyone else
          // looking at it during a long lock, and nothing is lost if this computer never
          // comes back before someone eventually submits the task.
          lockedSince = Date.now();
          const hadRecoveryReminder = !!idleNoTrackAlertRef.current;
          freezeNoTrackWindow(lockedSince);
          // If the 10-minute reminder had not fired yet, the pre-threshold countdown must
          // restart only after unlock. Do not let a refresh/redeploy during the lock restore
          // active time from before the machine was locked.
          if (!hadRecoveryReminder && !runningTaskRef.current) clearNoTrackCountdownStart();
          lockedTask = runningTaskRef.current;
          if (lockedTask) {
            lastAlertRef.current = Date.now();
            lockPausePromise = pauseTaskAt(lockedTask, lockedSince);
          }
        } else if (detector.screenState === "unlocked" && lockedSince) {
          const gap = Date.now() - lockedSince;
          const sleepStart = lockedSince;
          const task = lockedTask;
          const pendingPause = lockPausePromise;
          lockPausePromise = null;
          lockedSince = null;
          lockedTask = null;
          lastAlertRef.current = Date.now();
          const inactivityEventId = await recordInactivity("screen_locked", sleepStart, sleepStart + gap, task);
          const pauseConfirmed = !task || (await pendingPause) || await pauseTaskAt(task, sleepStart);
          if (!pauseConfirmed) warnUnconfirmedInactivityPause();
          // The previously-earned recovery amount survives the lock. Resume the same recovery
          // pot from the moment the screen becomes active again; the lock interval itself stays
          // exclusively in away/inactivity handling.
          const returnedAt = Date.now();
          const hadRecoveryReminder = !!idleNoTrackAlertRef.current;
          resumeNoTrackWindow(returnedAt);
          // With no existing recovery reminder, unlock begins a fresh 10-minute active/no-timer
          // countdown. With an existing reminder, resumeNoTrackWindow() preserves its slices.
          if (!hadRecoveryReminder && !runningTaskRef.current) {
            setNoTrackCountdownStart(returnedAt);
            noTrackHandledRef.current = false;
          }
          showAwayAlert(pauseConfirmed ? task : null, gap, sleepStart, inactivityEventId, null, "screen_locked");
        }
      });
      // Chrome enforces a minimum threshold of 60000ms for this API
      await detector.start({ threshold: 60000, signal: controller.signal });
      // Only mark the detector as started after start() succeeds. If permission/start fails,
      // the finally block clears the in-progress flag and the next user action can retry.
      idleDetectorStartedRef.current = true;
      idleDetectorActiveRef.current = true;
    } catch (err) {
      idleDetectorStartedRef.current = false;
      idleDetectorActiveRef.current = false;
      console.warn("[idle-detection] Could not start; will retry on the next user action.", err);
    } finally {
      idleDetectorStartingRef.current = false;
    }
  }

  async function requestBrowserNotifications() {
    if (!("Notification" in window)) {
      showToast("Browser notifications are not supported here", true);
      return "unsupported";
    }
    if (Notification.permission === "granted") return "granted";
    if (Notification.permission === "denied") {
      showToast("Notifications are blocked in your browser. Enable them from this site's browser settings.", true);
      return "denied";
    }
    try {
      const permission = await Notification.requestPermission();
      if (permission === "granted") {
        showToast("ClockBook notifications enabled");
        setAlertsBannerDismissed(true);
      }
      return permission;
    } catch (err) {
      showToast("Could not request notification permission", true);
      return Notification.permission || "default";
    }
  }

  function handleEnableAlerts() {
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission();
    }
    enableIdleDetection({ allowPermissionPrompt: true });
    setAlertsBannerDismissed(true);
  }

  // Restore OS lock/inactivity detection after every refresh or redeploy once the user is
  // authenticated, even when no timer is currently running. This matters because a deploy
  // replaces the page's IdleDetector instance; tying the restore only to myRunningTask meant
  // detection could stay off after an update until the person started another timer.
  // enableIdleDetection() never prompts on this background path: it only restarts when the
  // browser has already granted idle-detection permission. A later Start/Enable Alerts click
  // can still request permission if needed.
  useEffect(() => {
    if (authState !== "ready" || !currentUser) return;
    enableIdleDetection();
  }, [authState, currentUser?.id]);

  // ---------------------------------------------------------------
  // "Forgot to track" nudge: entirely separate from the sleep and lock detection above, and
  // does not read or write any of its internal state. Runs its own independent gap check, so
  // a tick arriving unexpectedly late (sleep, lock, or heavy throttling) resets this on its
  // own rather than depending on the sleep detector's signals. Only continuous, genuinely
  // active time with nothing running counts toward the threshold.
  // ---------------------------------------------------------------

  const NO_TRACK_THRESHOLD_MS = 10 * 60 * 1000;
  const NO_TRACK_PENDING_KEY = "clockbook_pending_no_track_alert";
  const NO_TRACK_COUNTDOWN_KEY_BASE = "clockbook_no_track_countdown_since";
  const NO_TRACK_SNOOZE_KEY_BASE = "clockbook_no_track_snooze_until";

  function noTrackSnoozeStorageKey() {
    if (!activeWorkspaceId || !currentUser?.id) return null;
    return `${NO_TRACK_SNOOZE_KEY_BASE}:${activeWorkspaceId}:${currentUser.id}`;
  }

  function noTrackCountdownStorageKey() {
    if (!activeWorkspaceId || !currentUser?.id) return null;
    return `${NO_TRACK_COUNTDOWN_KEY_BASE}:${activeWorkspaceId}:${currentUser.id}`;
  }
  const [idleNoTrackAlert, setIdleNoTrackAlert] = useState(() => {
    // Keep an unanswered no-track prompt through a normal browser refresh. Session storage is
    // intentionally used instead of permanent local storage: the prompt belongs to this tab's
    // current work session and should disappear when the tab/session itself is closed.
    try {
      const saved = sessionStorage.getItem(NO_TRACK_PENDING_KEY);
      if (!saved) return null;
      const parsed = JSON.parse(saved);
      if (!Number.isFinite(Number(parsed?.since))) return null;
      const windows = Array.isArray(parsed?.windows)
        ? parsed.windows
            .map((w) => ({ start: Number(w?.start), end: Number(w?.end) }))
            .filter((w) => Number.isFinite(w.start) && Number.isFinite(w.end) && w.end > w.start)
        : [];
      return {
        since: Number(parsed.since),
        ...(Number.isFinite(Number(parsed?.until)) ? { until: Number(parsed.until) } : {}),
        ...(windows.length ? { windows } : {}),
      };
    } catch (_) {
      return null;
    }
  });
  const noTrackSinceRef = useRef(idleNoTrackAlert?.since ? Number(idleNoTrackAlert.since) : Date.now());
  const noTrackCountdownScopeRef = useRef("");
  const noTrackSnoozeUntilRef = useRef(0);
  const [noTrackSnoozeUntil, setNoTrackSnoozeUntilState] = useState(0);
  const noTrackSnoozeScopeRef = useRef("");

  function setNoTrackSnoozeUntil(untilMs) {
    const until = Number(untilMs);
    noTrackSnoozeUntilRef.current = Number.isFinite(until) && until > Date.now() ? until : 0;
    setNoTrackSnoozeUntilState(noTrackSnoozeUntilRef.current);
    const key = noTrackSnoozeStorageKey();
    if (!key) return;
    try {
      if (noTrackSnoozeUntilRef.current) sessionStorage.setItem(key, String(noTrackSnoozeUntilRef.current));
      else sessionStorage.removeItem(key);
    } catch (_) { /* Continue with the in-memory deadline if storage is unavailable. */ }
  }
  const noTrackHandledRef = useRef(!!idleNoTrackAlert);
  const idleNoTrackAlertRef = useRef(idleNoTrackAlert);
  const forgotToTrackGapMsRef = useRef(Number(pendingRecoveryOnLoad?.gapMs) > 0 ? Number(pendingRecoveryOnLoad.gapMs) : null);
  const forgotToTrackWindowEndMsRef = useRef(Number.isFinite(Number(pendingRecoveryOnLoad?.windowEndMs)) ? Number(pendingRecoveryOnLoad.windowEndMs) : null);
  const forgotToTrackWindowsRef = useRef(Array.isArray(pendingRecoveryOnLoad?.recoveryWindows) ? pendingRecoveryOnLoad.recoveryWindows : null);
  const noTrackBrowserNotificationRef = useRef(null);

  function savePendingForgottenRecovery(gapMs, windowEndMs, recoveryWindows) {
    writeSessionJson(PENDING_RECOVERY_STORAGE_KEY, {
      gapMs: Number(gapMs) || 0,
      windowEndMs: Number(windowEndMs) || Date.now(),
      recoveryWindows: Array.isArray(recoveryWindows) ? recoveryWindows : [],
    });
  }

  function clearPendingForgottenRecovery() {
    writeSessionJson(PENDING_RECOVERY_STORAGE_KEY, null);
  }

  function setNoTrackCountdownStart(atMs) {
    const next = Math.min(Date.now(), Math.max(0, Number(atMs) || Date.now()));
    noTrackSinceRef.current = next;
    const storageKey = noTrackCountdownStorageKey();
    if (storageKey) {
      try { sessionStorage.setItem(storageKey, String(next)); } catch (_) {}
    }
    return next;
  }

  function clearNoTrackCountdownStart() {
    const storageKey = noTrackCountdownStorageKey();
    try {
      if (storageKey) sessionStorage.removeItem(storageKey);
      sessionStorage.removeItem(NO_TRACK_COUNTDOWN_KEY_BASE);
    } catch (_) {}
  }

  useEffect(() => {
    idleNoTrackAlertRef.current = idleNoTrackAlert;
    try {
      if (idleNoTrackAlert?.since) {
        sessionStorage.setItem(NO_TRACK_PENDING_KEY, JSON.stringify({
          since: idleNoTrackAlert.since,
          ...(idleNoTrackAlert.until ? { until: idleNoTrackAlert.until } : {}),
          ...(Array.isArray(idleNoTrackAlert.windows) && idleNoTrackAlert.windows.length ? { windows: idleNoTrackAlert.windows } : {}),
        }));
        // Once the reminder exists, its richer persisted state is the source of truth.
        clearNoTrackCountdownStart();
      } else {
        sessionStorage.removeItem(NO_TRACK_PENDING_KEY);
      }
    } catch (_) {
      // Storage can be unavailable in hardened/private browser contexts; the live prompt still works.
    }
  }, [idleNoTrackAlert]);

  // Snooze only postpones the reminder: retain the pending recovery slices so that
  // freezeNoTrackWindow/resumeNoTrackWindow still exclude screen-locked Away time.
  // Restore visibility at expiry even when no new no-track countdown is running.
  useEffect(() => {
    if (!noTrackSnoozeUntil) return;
    const expire = () => {
      if (Date.now() >= noTrackSnoozeUntilRef.current) setNoTrackSnoozeUntil(0);
    };
    const timeout = setTimeout(expire, Math.max(0, noTrackSnoozeUntil - Date.now()));
    window.addEventListener("focus", expire);
    document.addEventListener("visibilitychange", expire);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener("focus", expire);
      document.removeEventListener("visibilitychange", expire);
    };
  }, [noTrackSnoozeUntil]);

  // Persist the pre-10-minute countdown too, not just the reminder that appears after
  // the threshold. The key is scoped to this workspace and member, so refresh/redeploy keeps
  // the countdown while an intentional workspace switch cannot inherit it.
  useEffect(() => {
    if (authState !== "ready" || dataLoading || !currentUser || !activeWorkspaceId) return;
    const storageKey = noTrackCountdownStorageKey();
    if (!storageKey) return;
    const scope = `${activeWorkspaceId}:${currentUser.id}`;

    if (noTrackSnoozeScopeRef.current !== scope) {
      noTrackSnoozeScopeRef.current = scope;
      // Never carry a previous user/workspace's snooze into the new scope.
      noTrackSnoozeUntilRef.current = 0;
      setNoTrackSnoozeUntilState(0);
      try {
        const snoozeKey = noTrackSnoozeStorageKey();
        const savedUntil = Number(sessionStorage.getItem(snoozeKey));
        if (Number.isFinite(savedUntil) && savedUntil > Date.now()) {
          noTrackSnoozeUntilRef.current = savedUntil;
          setNoTrackSnoozeUntilState(savedUntil);
        } else if (snoozeKey) {
          sessionStorage.removeItem(snoozeKey);
        }
      } catch (_) { /* Storage is optional; do not interrupt recovery. */ }
    }

    if (noTrackCountdownScopeRef.current !== scope) {
      noTrackCountdownScopeRef.current = scope;
      try {
        const saved = Number(sessionStorage.getItem(storageKey));
        if (Number.isFinite(saved) && saved > 0 && saved <= Date.now()) {
          noTrackSinceRef.current = saved;
        }
        // Remove the previous release's unscoped key. Do not migrate it because there is no
        // reliable way to prove which workspace owned that timestamp.
        sessionStorage.removeItem(NO_TRACK_COUNTDOWN_KEY_BASE);
      } catch (_) {
        // If storage is unavailable, the live in-memory countdown still works.
      }
    }

    if (myRunningTask) {
      clearNoTrackCountdownStart();
      return;
    }
    if (idleNoTrackAlertRef.current || showForgottenRecovery) {
      clearNoTrackCountdownStart();
      return;
    }
    try {
      const saved = Number(sessionStorage.getItem(storageKey));
      if (Number.isFinite(saved) && saved > 0) return;
    } catch (_) {
      // If storage is unavailable, the live in-memory countdown still works.
      return;
    }
    setNoTrackCountdownStart(noTrackSinceRef.current);
  }, [authState, dataLoading, activeWorkspaceId, currentUser?.id, myRunningTask?.id, showForgottenRecovery]);

  function showNoTrackBrowserNotification(gapMs, silent = false, renotify = false) {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const text = `No timer has been running for about ${niceDuration(gapMs)}. Did you forget to start a clock?`;
    try {
      // The same tag replaces the existing reminder instead of stacking it.
      // Explicit browser repeats request a new visible alert; Slack retains
      // its previous silent browser mirror.
      const n = new Notification("Clockbook", recoveryNotificationOptions(text, {silent,renotify}));
      n.onclick = () => window.focus();
      noTrackBrowserNotificationRef.current = n;
    } catch (e) {
      // Some platforms restrict the Notification constructor, safe to ignore.
    }
  }

  async function sendNoTrackNotification(gapMs) {
    const text = `No timer has been running for about ${niceDuration(gapMs)}. Did you forget to start a clock?`;
    // Do not wait for the best-effort Slack relay before displaying the first
    // browser notification: it could otherwise arrive after the prompt resolves.
    showNoTrackBrowserNotification(gapMs);
    try {
      await api.relayNotification(text);
    } catch (err) {
      // Slack relay remains best-effort, and is only called for the first alert.
    }
  }

  const [recoveryRepeatPolicy,setRecoveryRepeatPolicy] = useState(null);
  const recoveryPolicyScope = JSON.stringify([activeWorkspaceId,currentUser?.id]);
  const recoverySessionActive = authState === "ready" && !!activeWorkspaceId && !!currentUser && !duplicateTabBlocked;
  const pendingRecoveryNotification = recoverySessionActive && !!idleNoTrackAlert && noTrackSnoozeUntil <= Date.now();
  // Read the small runtime policy at sign-in, and refresh it while an alert is
  // pending. The first reminder never waits for settings or connectivity.
  useEffect(() => {
    if (!recoverySessionActive) {setRecoveryRepeatPolicy(null);return;}
    if (currentUser?.notification_channel === "slack") return;
    let active=true, loading=false;
    const token=getToken();
    const load=async()=>{
      if(!active||loading||!token||token!==getToken())return;
      loading=true;
      try {
        const policy=await api.getRecoveryNotificationPolicy();
        if(active&&token===getToken()&&validRecoveryRepeat(policy?.repeat_minutes)){
          setRecoveryRepeatPolicy(old=>old?.scope===recoveryPolicyScope&&old?.minutes===policy.repeat_minutes?old:{scope:recoveryPolicyScope,minutes:policy.repeat_minutes});
        }
      } catch (_) { /* Keep the last known policy for this workspace; the recovery prompt is independent. */ }
      finally {loading=false;}
    };
    load();
    const iv=pendingRecoveryNotification?setInterval(load,30000):null;
    if(pendingRecoveryNotification)window.addEventListener("focus",load);
    return ()=>{active=false;if(iv!==null)clearInterval(iv);window.removeEventListener("focus",load);};
  }, [recoverySessionActive,pendingRecoveryNotification,recoveryPolicyScope,currentUser?.notification_channel]);

  const recoveryRepeatMinutes = recoveryRepeatPolicy?.scope === recoveryPolicyScope ? recoveryRepeatPolicy.minutes : null;
  useEffect(() => {
    if (!pendingRecoveryNotification || idleNoTrackAlert?.until) {
      if (noTrackBrowserNotificationRef.current) {
        noTrackBrowserNotificationRef.current.close();
        noTrackBrowserNotificationRef.current = null;
      }
      return;
    }
    const delivery=recoveryRepeatDelivery(currentUser?.notification_channel,recoveryRepeatMinutes);
    if(!delivery)return; // no repeat, or policy not yet loaded
    const sessionToken=getToken();
    const refreshBrowserNotification=()=>{
      const now=Date.now();
      const alert=idleNoTrackAlertRef.current;
      if(!canRepeatRecoveryNotification({alert,now,snoozeUntil:noTrackSnoozeUntilRef.current,
          screenLocked:isScreenLockedRef.current,running:!!runningTaskRef.current,
          sessionCurrent:!!sessionToken&&sessionToken===getToken()}))return;
      showNoTrackBrowserNotification(noTrackAlertGapMs(alert,now),delivery.silent,delivery.renotify);
    };
    const iv=setInterval(refreshBrowserNotification,delivery.intervalMs);
    return ()=>clearInterval(iv);
  }, [idleNoTrackAlert,pendingRecoveryNotification,recoveryRepeatMinutes,currentUser?.notification_channel,recoveryPolicyScope]);

  useEffect(() => {
    const CHECK_MS = 15000;
    // Deliberately does NOT treat document.hidden as "away". Switching to check email or
    // Slack for a moment is completely normal and should not restart this countdown.
    // isScreenLockedRef reflects the OS's actual reported lock state (via the IdleDetector
    // API used for the sleep alert above) when that's available, which is the reliable
    // signal: it stays accurate even if this tab itself gets throttled or fully frozen in
    // the background, which a gap-based guess alone cannot tell apart from real sleep. The
    // gap check below remains only as a fallback for browsers or situations where
    // IdleDetector isn't available or hasn't been granted permission.
    const GAP_TOLERANCE_MS = 2 * 60 * 1000;
    let lastTick = Date.now();
    const iv = setInterval(() => {
      const nowTick = Date.now();
      const gap = nowTick - lastTick;
      lastTick = nowTick;
      // When IdleDetector genuinely started, its real OS-reported lock state is trusted
      // exclusively, the timing gap is not consulted at all in that case, since a frozen or
      // heavily throttled background tab can produce a large gap while the lock state
      // correctly still says "not locked", and the gap must not override that. The gap
      // fallback only applies when IdleDetector never started at all (unsupported browser,
      // permission denied, or the start() call itself failed).
      const awayJustNow = idleDetectorActiveRef.current
        ? isScreenLockedRef.current
        : gap > GAP_TOLERANCE_MS;
      const hasRunningTask = !!runningTaskRef.current;
      if (hasRunningTask) {
        noTrackSinceRef.current = nowTick;
        clearNoTrackCountdownStart();
        noTrackHandledRef.current = false;
        return;
      }
      if (awayJustNow) {
        // With the timing-gap fallback, the away period began at the previous successful
        // check, not when this delayed callback finally woke up. Freeze there so the sleep
        // gap itself can never leak into the recovery pot. IdleDetector locks are already
        // frozen by the real lock event above.
        const awayStartedAt = idleDetectorActiveRef.current ? nowTick : Math.max(0, nowTick - gap);
        freezeNoTrackWindow(awayStartedAt);
        if (!idleNoTrackAlertRef.current) {
          setNoTrackCountdownStart(nowTick);
          noTrackHandledRef.current = false;
        }
        return;
      }
      // A recovery reminder that was already visible before a genuine lock/away period remains
      // frozen at the exact moment the away period began. Do not silently extend that same
      // recovery window across the away period or create a second reminder behind it.
      if (idleNoTrackAlertRef.current) return;
      if (nowTick < noTrackSnoozeUntilRef.current) return;
      if (noTrackSnoozeUntilRef.current) setNoTrackSnoozeUntil(0);
      if (noTrackHandledRef.current) return;
      if (nowTick - noTrackSinceRef.current < NO_TRACK_THRESHOLD_MS) return;
      noTrackHandledRef.current = true;
      const gapMs = nowTick - noTrackSinceRef.current;
      const alert = { since: noTrackSinceRef.current };
      idleNoTrackAlertRef.current = alert;
      clearNoTrackCountdownStart();
      setIdleNoTrackAlert(alert);
      sendNoTrackNotification(gapMs);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, CHECK_MS);
    return () => clearInterval(iv);
  }, []);

  async function logHelpEvent(direction, colleagueId, seconds, source, adjusted = false, context = "", inactivityEventId = null) {
    try {
      await api.createHelpEvent(colleagueId, direction, seconds, source, adjusted, context, inactivityEventId);
      showToast(direction === "helped" ? "Logged, thanks for helping out" : "Logged, glad you got help");
    } catch (err) {
      showToast("Could not log that, please try again", true);
    }
  }

  // ---------------------------------------------------------------
  // Browser-gone detection: catches a closed tab, a crashed browser, or the machine actually
  // shutting down, none of which leave any JS running to notice the gap the way sleep and
  // lock detection can, since those depend on this same execution context waking back up.
  // The only signal available here is a periodic "still here" ping while a timer runs, and a
  // check for a stale one the next time this app loads at all, on any device.
  // ---------------------------------------------------------------

  const HEARTBEAT_STALE_MS = 2 * 60 * 1000;
  const staleCheckedRef = useRef(false);

  useEffect(() => {
    if (!myRunningTask) return;
    const iv = setInterval(() => {
      if (isScreenLockedRef.current) return;
      api.sendHeartbeat(myRunningTask.id).catch(() => {
        // A missed ping is fine, this is just a periodic best-effort signal, the next
        // successful one (or the stale check on a future load) is what actually matters
      });
    }, 45000);
    return () => clearInterval(iv);
  }, [myRunningTask && myRunningTask.id]);

  useEffect(() => {
    if (dataLoading || staleCheckedRef.current || !currentUser) return;
    staleCheckedRef.current = true;
    const task = tasks.find((t) => t.owner_id === currentUser.id && t.status === "running");
    if (!task) return;
    const lastSeen = task.last_heartbeat_at ? new Date(task.last_heartbeat_at).getTime() : new Date(task.segments[task.segments.length - 1].start).getTime();
    const gapMs = Date.now() + clockOffsetRef.current - lastSeen;
    if (gapMs < HEARTBEAT_STALE_MS) return;
    (async () => {
      try {
        const updated = await api.pauseTask(task.id, new Date(lastSeen).toISOString());
        mergeTask(updated);
        const inactivityEventId = await recordInactivity("stale_gap", lastSeen - clockOffsetRef.current, Date.now(), task);
        showAwayAlert(task, gapMs, lastSeen, inactivityEventId, "was closed, shut down, or lost connection");
      } catch (err) {
        // If this fails, the task is still visibly running on the dashboard and the person
        // can pause or adjust it themselves, nothing is silently lost
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataLoading, currentUser]);

  // ---------------------------------------------------------------
  // Google Calendar meeting check (optional, per person, entirely separate from the sleep
  // and lock detection above). Only ever runs at all for someone who has connected their own
  // calendar. It checks whether or not a normal task timer is currently running.
  // ---------------------------------------------------------------

  // Shows a one-time toast for the result of the Google OAuth redirect, then removes the
  // query param so refreshing the page does not show it again
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const calendarResult = params.get("calendar");
    if (!calendarResult) return;
    if (calendarResult === "connected") {
      showToast("Google Calendar connected");
      loadAll();
    } else if (calendarResult === "error") {
      showToast("Could not connect Google Calendar, please try again", true);
    }
    params.delete("calendar");
    const newSearch = params.toString();
    window.history.replaceState({}, "", window.location.pathname + (newSearch ? `?${newSearch}` : ""));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const promptedMeetingIdsRef = useRef(loadPromptedMeetingIds());

  useEffect(() => {
    const iv = setInterval(async () => {
      if (!currentUser || !currentUser.google_calendar_connected) return;
      const task = runningTaskRef.current || null;
      const token = getToken();
      try {
        const { meeting } = await api.getMeetingNow();
        if (token !== getToken() || currentUserRef.current?.id !== currentUser.id) return;
        if (meeting && !promptedMeetingIdsRef.current.has(meeting.id)) {
          promptedMeetingIdsRef.current.add(meeting.id);
          savePromptedMeetingIds(promptedMeetingIdsRef.current);
          const nextMeetingAlert = { task, summary: meeting.summary, meetingId: meeting.id, startsAt: meeting.starts_at, endsAt: meeting.ends_at, meetUrl: googleMeetHref(meeting.meet_url), memberId: currentUser.id, tenantId: currentUser.tenant_id, raisedAt: Date.now() };
          writeSessionJson(PENDING_MEETING_STORAGE_KEY, nextMeetingAlert);
          setMeetingAlert(nextMeetingAlert);
          const meetingTiming = Date.parse(meeting.starts_at || "") > Date.now()
            ? "is scheduled to start shortly" : "looks like it's starting now";
          const alertText = task
            ? `${meeting.summary} ${meetingTiming}. Pause the timer for ${task.client_name}: ${task.name}?`
            : `${meeting.summary} ${meetingTiming}. Start tracking the meeting in ClockBook?`;
          let sentViaSlack = false;
          try {
            const result = await api.relayNotification(alertText);
            sentViaSlack = !!result.sent;
          } catch (err) {
            sentViaSlack = false;
          }
          if (token !== getToken() || currentUserRef.current?.id !== currentUser.id) return;
          if (!sentViaSlack && "Notification" in window && Notification.permission === "granted") {
            try {
              const n = new Notification("Clockbook", {
                body: alertText,
                tag: "clockbook-meeting-alert",
                requireInteraction: true,
              });
              n.onclick = () => window.focus();
            } catch (e) {
              // Some platforms restrict the Notification constructor, safe to ignore
            }
          }
        }
      } catch (err) {
        // a missed check is not worth interrupting the person, it will retry on the next tick
      }
    }, 60000);
    return () => clearInterval(iv);
  }, [currentUser]);

  async function connectGoogleCalendar() {
    try {
      const { url } = await api.getGoogleConnectUrl();
      window.location.href = url;
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function disconnectGoogleCalendar() {
    try {
      const updated = await api.disconnectGoogleCalendar();
      setCurrentUser(updated);
      setMembers((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      showToast("Google Calendar disconnected");
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function connectSlack(slackEmail) {
    const updated = await api.connectSlack(currentUser.id, slackEmail);
    setCurrentUser(updated);
    setMembers((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    showToast("Slack connected");
  }

  async function disconnectSlack() {
    try {
      const updated = await api.disconnectSlack(currentUser.id);
      setCurrentUser(updated);
      setMembers((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      showToast("Slack disconnected");
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function testSlack() {
    await api.testSlack(currentUser.id);
  }

  async function updateNotificationChannel(channel) {
    try {
      const updated = await api.updateNotificationChannel(currentUser.id, channel);
      setCurrentUser(updated);
      setMembers((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function addTeammate(name, email, role) {
    const invitation = await api.createTenantInvitation(name.trim(), email.trim(), role);
    setInvitationRefreshKey((value) => value + 1);
    return invitation;
  }

  async function addStaffManually(name, email, password) {
    const created = await api.createMember(name.trim(), email.trim(), password);
    setMembers((prev) => [...prev, created]);
    return created;
  }

  async function setMemberCredentials(memberId, email, password) {
    const updated = await api.setMemberCredentials(memberId, email.trim(), password);
    setMembers((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
  }

  async function deleteMember(memberId) {
    await api.deleteMember(memberId);
    setMembers((prev) => prev.filter((m) => m.id !== memberId));
  }

  async function changeMemberRole(memberId, role) {
    try {
      const current = members.find((m) => m.id === memberId);
      const updated = await api.updateMemberRole(memberId, role, current?.version || 1);
      setMembers((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function changeMemberCapacity(memberId, weeklyCapacityHours, capacityEffectiveFrom = null) {
    try {
      const current = members.find((m) => m.id === memberId);
      const updated = await api.updateMemberCapacity(memberId, weeklyCapacityHours, capacityEffectiveFrom, current?.version || 1);
      setMembers((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      if (updated.id === currentUser.id) setCurrentUser(updated);
      showToast(`Capacity updated: ${Number(updated.weekly_capacity_hours || 0).toFixed(1)}h/week${updated.capacity_effective_from ? ` from ${formatDate(updated.capacity_effective_from)}` : ""}`);
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function changeMemberTimezone(memberId, timezoneName) {
    try {
      const current = members.find((m) => m.id === memberId);
      const updated = await api.updateMemberTimezone(memberId, timezoneName, current?.version || 1);
      setMembers((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      if (updated.id === currentUser.id) setCurrentUser(updated);
      showToast(updated.timezone_name ? `Time zone updated: ${updated.timezone_name}` : "Time zone cleared");
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function changeMemberWorkArrangement(memberId, workArrangement) {
    try {
      const current = members.find((m) => m.id === memberId);
      const updated = await api.updateMemberWorkArrangement(memberId, workArrangement, current?.version || 1);
      setMembers((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      if (updated.id === currentUser.id) setCurrentUser(updated);
      showToast(`Work arrangement updated: ${updated.work_arrangement === "remote" ? "Remote" : "Office"}`);
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function confirmInitialTimezone(timezoneName) {
    const updated = await api.setInitialTimezone(timezoneName);
    setCurrentUser(updated);
    setMembers((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
  }

  async function changeMemberInsightsPermission(memberId, enabled) {
    try {
      const current = members.find((m) => m.id === memberId);
      const updated = await api.updateMemberInsightsPermission(memberId, enabled, current?.version || 1);
      setMembers((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      showToast(`${enabled ? "Enabled" : "Disabled"} leave & capacity insights for ${updated.name}`);
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function changeMemberAdditionalPermissions(memberId, permissions) {
    try {
      const current = members.find((m) => m.id === memberId);
      const updated = await api.updateMemberAdditionalPermissions(memberId, permissions, current?.version || 1);
      setMembers((prev) => prev.map((m) => m.id === memberId ? updated : m));
      if (currentUser?.id === memberId) setCurrentUser(updated);
    } catch (err) {
      alert(err.message || "Could not update permissions");
    }
  }

  async function addPod(name) {
    try {
      const pod = await api.createPod(name.trim());
      setPods((prev) => [...prev, pod].sort((a, b) => a.name.localeCompare(b.name)));
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function deletePodHandler(id) {
    try {
      await api.deletePod(id);
      setPods((prev) => prev.filter((p) => p.id !== id));
      // members who were in this pod are now unassigned server-side, reflect that locally
      setMembers((prev) => prev.map((m) => (m.pod_id === id ? { ...m, pod_id: null } : m)));
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function assignMemberPod(memberId, podId) {
    try {
      const current = members.find((m) => m.id === memberId);
      const updated = await api.updateMemberPod(memberId, podId, current?.version || 1);
      setMembers((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      if (updated.id === currentUser.id) {
        setCurrentUser(updated);
        if (current?.pod_id !== updated.pod_id) await loadAll();
      }
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function refreshTasks() {
    const tk = await api.getTasks();
    setTasks(tk);
  }

  async function refreshKarbonPlannerTasks() {
    const token = getToken();
    const fresh = await api.getTasks();
    if (token && token === getToken()) setTasks(fresh);
  }

  function mergeKarbonPlannerTasks(created) {
    const incoming = new Map(created.map(t => [t.id, t]));
    setTasks(previous => [...created.filter(t => !previous.some(p => p.id === t.id)), ...previous.map(t => {
      const updated = incoming.get(t.id);
      return updated ? {...t, execution_date: updated.execution_date, plan_for_later: updated.plan_for_later,
        last_missed_plan_date: updated.last_missed_plan_date, planned_start_minute:updated.planned_start_minute, estimated_minutes:updated.estimated_minutes, planned_reminder_enabled:updated.planned_reminder_enabled} : t;
    })]);
  }

  function mergeWorkweekPlanningTask(updated) {
    // A concurrent timer transition remains authoritative. Planner responses
    // update planning fields only, never live timer status or segments.
    setTasks(previous => previous.map(t => t.id===updated.id ? {...t,
      execution_date:updated.execution_date, plan_for_later:updated.plan_for_later,
      last_missed_plan_date:updated.last_missed_plan_date, planned_start_minute:updated.planned_start_minute,
      estimated_minutes:updated.estimated_minutes, planned_reminder_enabled:updated.planned_reminder_enabled} : t));
  }

  function mergeTask(updated) {
    setTasks((prev) => prev.map((t) => (t.id === updated.id ? { ...updated, handed_over: updated.handed_over ?? t.handed_over, assigned_to_name: updated.handed_over == null ? t.assigned_to_name : updated.assigned_to_name, reassigned_from_name: updated.handed_over == null ? t.reassigned_from_name : updated.reassigned_from_name, assigned_to_id: updated.handed_over == null ? t.assigned_to_id : updated.assigned_to_id, reassigned_from_id: updated.handed_over == null ? t.reassigned_from_id : updated.reassigned_from_id } : t)));
  }

  async function reconcileTimerAfterUncertainRequest(originalError) {
    showToast("Could not confirm timer update. Checking status…", true);
    try {
      const freshTasks = await api.getTasksForTimerReconcile();
      setTasks(freshTasks);
      showToast("Timer status refreshed");
    } catch (reconcileError) {
      const detail = originalError?.message || reconcileError?.message || "Network error";
      showToast(`Could not confirm timer status (${detail}). Check your connection and try again.`, true);
    }
  }

  async function startTask(taskId, startCount, quickSwitch = null) {
    if (!currentUser || timerActionPendingRef.current) return;
    const token = getToken();
    const memberId = currentUser.id;
    if (!quickSwitch && "Notification" in window && Notification.permission === "default") {
      // Tied to this click so the browser treats it as a genuine user request, not spam
      Notification.requestPermission();
    }
    if (!quickSwitch) enableIdleDetection({ allowPermissionPrompt: true });
    timerActionPendingRef.current = { taskId, action: "start" };
    setTimerActionPending(timerActionPendingRef.current);
    try {
      const updated = quickSwitch ? await api.quickSwitchAction(quickSwitch) : await api.startTaskInteractive(taskId, startCount != null ? startCount : null);
      if (quickSwitch && (getToken() !== token || currentUserRef.current?.id !== memberId)) return false;
      console.log("[timer-diagnostic] start response", {
        id: updated.id, status: updated.status,
        lastSegmentStart: updated.segments?.length ? updated.segments[updated.segments.length - 1].start : null,
        lastSegmentEnd: updated.segments?.length ? updated.segments[updated.segments.length - 1].end : null,
      });
      let pausedPreviousTask = null;
      setTasks((prev) => {
        // Computed fresh from prev, the actual current state at the moment this update
        // applies, rather than from the outer tasks variable, which reflects whatever
        // render created this specific function instance and could be stale by now
        const previouslyRunning = prev.find(
          (t) => t.owner_id === currentUser.id && t.status === "running" && t.id !== taskId
        );
        pausedPreviousTask = previouslyRunning || null;
        return prev.map((t) => {
          if (t.id === updated.id) return updated;
          if (previouslyRunning && t.id === previouslyRunning.id) {
            const segs = t.segments.length ? [...t.segments] : [];
            if (segs.length && !segs[segs.length - 1].end) {
              segs[segs.length - 1] = { ...segs[segs.length - 1], end: new Date().toISOString() };
            }
            return { ...t, status: "paused", segments: segs };
          }
          return t;
        });
      });
      if (pausedPreviousTask) {
        showToast(`Paused "${pausedPreviousTask.client_name}: ${pausedPreviousTask.name}" to start this task`);
      }
      return updated.status === "running";
    } catch (err) {
      if (quickSwitch) { if (getToken() === token && currentUserRef.current?.id === memberId) await reconcileTimerAfterUncertainRequest(err); return false; }
      if (err.status === 409 && err.message === "This task contains recorded time from a previous day. Please submit it before continuing your work today.") {
        if (getToken() !== token || currentUserRef.current?.id !== memberId) return;
        if (window.confirm(`${err.message}\n\nOpen the existing submission form?`)) {
          try {
            const freshTasks = await api.getTasksForTimerReconcile();
            if (getToken() !== token || currentUserRef.current?.id !== memberId) return;
            const task = freshTasks.find(t => t.id === taskId && t.owner_id === memberId && ["todo", "paused"].includes(t.status));
            setTasks(freshTasks);
            if (task) {
              setStartCountPrompt(null);
              setView("dashboard");
              setCompletingTask({...task, previousDaySubmissionOnly: true});
            } else showToast("Task status changed. Please review your tasks.", true);
          } catch (refreshError) {
            if (getToken() === token) showToast(refreshError.message || "Could not load the submission form.", true);
          }
        }
      } else await reconcileTimerAfterUncertainRequest(err);
    } finally {
      if (timerActionPendingRef.current?.taskId === taskId && timerActionPendingRef.current?.action === "start") {
        timerActionPendingRef.current = null;
        setTimerActionPending(null);
      }
    }
  }

  // A task that tracks a number needs that starting figure once, the first time it is
  // started. Once start_count is set, resuming after a pause skips straight to starting.
  function requestStart(task) {
    if (sleepAlertRef.current) {
      showToast("Resolve the time-away check before starting or resuming a timer.", true);
      return;
    }
    if (idleNoTrackAlertRef.current || showForgottenRecovery) {
      showToast("Resolve the forgotten-time recovery before starting or resuming a timer.", true);
      return;
    }
    if (task.tracks_number_label && task.start_count == null) {
      setStartCountPrompt(task);
    } else {
      startTask(task.id, null);
    }
  }

  // Recovery has already been committed successfully before this helper is called, so do not
  // send the automatic continuation back through requestStart's unresolved-recovery guard.
  // React state from the recovery modal may still belong to the render that initiated the save,
  // which previously produced a false red "Resolve the forgotten-time recovery" toast even
  // though the recovered time had already been recorded. Away still keeps priority.
  function continueAfterSuccessfulRecovery(task) {
    if (!task) return;
    if (sleepAlertRef.current) {
      postAwayStartTaskRef.current = task;
      return;
    }
    if (task.tracks_number_label && task.start_count == null) {
      setStartCountPrompt(task);
    } else {
      startTask(task.id, null);
    }
  }

  function startNoTrackCountdownFromClosedTask(task) {
    // Start the no-timer clock from the exact server-confirmed end of the segment that just
    // closed. The 15-second no-track watcher is only a fallback observer; using its most
    // recent tick here could make recovery begin a few seconds before the timer actually
    // stopped, which the backend correctly rejects as overlapping tracked time.
    if (idleNoTrackAlertRef.current || showForgottenRecovery) return;
    const segments = Array.isArray(task?.segments) ? task.segments : [];
    const lastClosed = [...segments].reverse().find((seg) => seg?.end);
    const serverEndMs = lastClosed?.end ? new Date(lastClosed.end).getTime() : NaN;
    const localEndMs = Number.isFinite(serverEndMs)
      ? serverEndMs - clockOffsetRef.current
      : Date.now();
    setNoTrackCountdownStart(localEndMs);
    noTrackHandledRef.current = false;
  }

  async function pauseTask(taskId, endAt, quickSwitch = null) {
    if (timerActionPendingRef.current) return;
    const token = getToken(), memberId = currentUser?.id;
    timerActionPendingRef.current = { taskId, action: "pause" };
    setTimerActionPending(timerActionPendingRef.current);
    try {
      const updated = quickSwitch ? await api.quickSwitchAction(quickSwitch) : await api.pauseTaskInteractive(taskId, endAt);
      if (quickSwitch && (getToken() !== token || currentUserRef.current?.id !== memberId)) return false;
      console.log("[timer-diagnostic] pause response", {
        id: updated.id, status: updated.status,
        lastSegmentStart: updated.segments?.length ? updated.segments[updated.segments.length - 1].start : null,
        lastSegmentEnd: updated.segments?.length ? updated.segments[updated.segments.length - 1].end : null,
        openSegmentsRemaining: (updated.segments || []).filter((s) => !s.end).length,
      });
      mergeTask(updated);
      startNoTrackCountdownFromClosedTask(updated);
      return updated.status === "paused";
    } catch (err) {
      if (!quickSwitch || (getToken() === token && currentUserRef.current?.id === memberId)) await reconcileTimerAfterUncertainRequest(err);
      return false;
    } finally {
      if (timerActionPendingRef.current?.taskId === taskId && timerActionPendingRef.current?.action === "pause") {
        timerActionPendingRef.current = null;
        setTimerActionPending(null);
      }
    }
  }

  async function resetTask(taskId) {
    try {
      const updated = await api.resetTask(taskId);
      mergeTask(updated);
      showToast("Time reset");
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function submitCompletion(taskId, note, endCount, adjustedSeconds, role, taskType, clientId, period, learning, reductionWorkDate, closeKarbon=false, continueWork=false) {
    const token=getToken();
    const memberId=currentUserRef.current?.id;
    const wasRunning = tasks.find((task) => task.id === taskId)?.status === "running";
    try {
      if (continueWork) {
        const result = await api.submitTask(taskId, note || "", endCount != null ? endCount : null, adjustedSeconds != null ? adjustedSeconds : null, role, taskType, clientId, period, learning, reductionWorkDate, true);
        if (token !== getToken() || memberId !== currentUserRef.current?.id) return;
        const {submitted, continuation} = result;
        mergeTask(submitted);
        setTasks(prev => [continuation, ...prev.filter(t => t.id !== continuation.id)]);
        if (wasRunning) startNoTrackCountdownFromClosedTask(submitted);
        setCompletingTask(null);
        // A continuation is only a new To Do task. Starting it is a separate,
        // explicit action, even when the previous task was from an earlier day.
        showToast(`Time submitted. Continuation planned for ${continuation.execution_date || "the next working day"}. Start it when ready.`);
        return;
      }
      const updated = await api.submitTask(taskId, note || "", endCount != null ? endCount : null, adjustedSeconds != null ? adjustedSeconds : null, role, taskType, clientId, period, learning, reductionWorkDate);
      mergeTask(updated);
      if (wasRunning) startNoTrackCountdownFromClosedTask(updated);
      setCompletingTask(null);
      showToast("Task submitted");
      if(closeKarbon && token===getToken()){
        try{await api.closeKarbonTask(taskId);if(token===getToken())showToast("Time submitted and Karbon work closed");}
        catch(err){if(token===getToken())showToast(`Time saved. Karbon closure not confirmed: ${err.message}. Sync Karbon work before retrying.`,true);}
      }
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function deleteTask(taskId) {
    try {
      await api.deleteTask(taskId);
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function correctTaskClient(taskId, payload) {
    const token = getToken();
    const memberId = currentUserRef.current?.id;
    const updated = await api.editTask(taskId, payload);
    if (getToken() !== token || currentUserRef.current?.id !== memberId) return;
    setTasks(prev => prev.map(t => t.id === taskId && t.owner_id === memberId && t.status !== "submitted" && Object.entries(payload.expected).every(([k,v]) => (t[k] || "") === v)
      ? {...t, client_id: updated.client_id, client_name: updated.client_name, name: updated.name, role: updated.role, task_type: updated.task_type, can_change_client: updated.can_change_client} : t));
    showToast("Task updated");
  }

  async function reassignTask(taskId, ownerId) {
    try {
      const token = getToken();
      const memberId = currentUserRef.current?.id;
      const updated = await api.reassignTask(taskId, ownerId);
      if (getToken() !== token || currentUserRef.current?.id !== memberId) return;
      if (updated.id !== taskId) {
        setTasks(prev => [...prev.filter(t => t.id !== updated.id), updated]);
        showToast("Task handed over. Both owners can work on their own independent tasks.");
      } else {
        mergeTask(updated);
        showToast("Task reassigned");
      }
      try {
        const fresh = await api.getTasks();
        if (getToken() === token && currentUserRef.current?.id === memberId) setTasks(fresh);
      } catch {
        showToast("Task reassigned. Refresh the dashboard to see handover details.");
      }
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function togglePushed(taskId) {
    try {
      const updated = await api.togglePushed(taskId);
      mergeTask(updated);
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function addClient(name, code) {
    const client = await api.createClient(name.trim(), code);
    setClients((prev) => [...prev, client]);
    return client;
  }

  async function importClients(rows) {
    const result = await api.importClients(rows);
    const [freshClients, freshBankAccounts] = await Promise.all([api.getClients(), api.getBankAccounts()]);
    setClients(freshClients);
    setBankAccounts(freshBankAccounts);
    showToast(`${result.imported_clients} client${result.imported_clients === 1 ? "" : "s"} imported`);
    return result;
  }

  async function assignClientPod(clientId, podId) {
    const current = clients.find((c) => c.id === clientId);
    const updated = await api.setClientPod(clientId, podId, current?.version || 1);
    setClients((prev) => prev.map((c) => c.id === updated.id ? updated : c));
  }

  async function updateClient(clientId, name, code) {
    const current = clients.find((c) => c.id === clientId);
    const updated = await api.updateClient(clientId, name, code, current?.version || 1);
    setClients((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    setTasks((prev) => prev.map((t) => (t.client_id === updated.id ? { ...t, client_name: updated.name } : t)));
  }

  async function mergeClients(keepId, duplicateId) {
    const keptClient = await api.mergeClients(keepId, duplicateId);
    setClients((prev) => prev.filter((c) => c.id !== duplicateId).map((c) => (c.id === keptClient.id ? keptClient : c)));
    setTasks((prev) => prev.map((t) => (t.client_id === duplicateId ? { ...t, client_id: keepId, client_name: keptClient.name } : t)));
    setBankAccounts((prev) => prev.map((a) => (a.client_id === duplicateId ? { ...a, client_id: keepId } : a)));
  }

  async function deleteClient(clientId) {
    await api.deleteClient(clientId);
    setClients((prev) => prev.filter((c) => c.id !== clientId));
  }

  async function addBankAccount(clientId, name) {
    const account = await api.createBankAccount(clientId, name.trim());
    setBankAccounts((prev) => [...prev, account]);
    return account;
  }

  async function deleteBankAccount(accountId) {
    await api.deleteBankAccount(accountId);
    setBankAccounts((prev) => prev.filter((a) => a.id !== accountId));
  }

  async function addRole(name) {
    const role = await api.createRole(name.trim());
    setRoles((prev) => [...prev, role]);
  }

  async function deleteRole(id) {
    await api.deleteRole(id);
    setRoles((prev) => prev.filter((r) => r.id !== id));
  }

  async function addTaskType(name, isBillable = false) {
    const taskType = await api.createTaskType(name.trim(), isBillable);
    setTaskTypes((prev) => [...prev, taskType]);
  }

  async function updateTaskTypeBilling(id, isBillable) {
    const current = taskTypes.find((t) => t.id === id);
    const updated = await api.updateTaskTypeBilling(id, isBillable, current?.version || 1);
    setTaskTypes((prev) => prev.map((t) => t.id === id ? updated : t));
  }

  async function updateTaskTypePeriod(id, periodTypes, periodRequired) {
    const current = taskTypes.find((t) => t.id === id);
    const updated = await api.updateTaskTypePeriod(id, periodTypes, periodRequired, current?.version || 1);
    setTaskTypes((prev) => prev.map((t) => t.id === id ? updated : t));
  }

  async function deleteTaskType(id) {
    await api.deleteTaskType(id);
    setTaskTypes((prev) => prev.filter((t) => t.id !== id));
  }

  async function addTrackedMetric(name) {
    const metric = await api.createTrackedMetric(name.trim());
    setTrackedMetrics((prev) => [...prev, metric]);
  }

  async function deleteTrackedMetric(id) {
    await api.deleteTrackedMetric(id);
    setTrackedMetrics((prev) => prev.filter((m) => m.id !== id));
  }

  async function addLearningCategory(name) {
    const category = await api.createLearningCategory(name.trim());
    setLearningCategories((prev) => [...prev, category].sort((a, b) => a.name.localeCompare(b.name)));
    return category;
  }

  async function updateLearningCategory(id, changes, expectedVersion) {
    const updated = await api.updateLearningCategory(id, changes, expectedVersion);
    setLearningCategories((prev) => {
      const without = prev.filter((c) => c.id !== id);
      return updated.is_active ? [...without, updated].sort((a, b) => a.name.localeCompare(b.name)) : without;
    });
    return updated;
  }

  async function createLearningDevelopmentTask(payload, startImmediately = false) {
    try {
      await createTasks([payload], startImmediately);
      setShowLearningDevelopmentTask(false);
    } catch (err) {
      showToast(err.message || "Could not add Learning & Development task", true);
      throw err;
    }
  }

  async function createQuickMeeting(payload) {
    if (idleNoTrackAlertRef.current || showForgottenRecovery) {
      const message = "Resolve the forgotten-time recovery before starting a meeting timer.";
      showToast(message, true);
      throw new Error(message);
    }
    try {
      const result = await api.createQuickMeeting(payload);
      if (result.event_id) {
        promptedMeetingIdsRef.current.add(result.event_id);
        savePromptedMeetingIds(promptedMeetingIdsRef.current);
      }
      const refreshed = await api.getTasks();
      setTasks(refreshed);
      showToast(`Meeting created and tracking started: ${result.summary}`);
      return result;
    } catch (err) {
      showToast(err.message || "Could not create the meeting", true);
      throw err;
    }
  }

  async function startAdHocMeeting(colleagueId = null) {
    if (idleNoTrackAlertRef.current || showForgottenRecovery) {
      const message = "Resolve the forgotten-time recovery before starting a meeting timer.";
      showToast(message, true);
      throw new Error(message);
    }
    const colleague = colleagueId ? members.find((m) => m.id === colleagueId) : null;
    try {
      await api.startAdHocMeeting(colleagueId);
      const refreshed = await api.getTasks();
      setTasks(refreshed);
      setShowAdHocMeeting(false);
      showToast(`Now tracking ad hoc meeting${colleague ? ` with ${colleague.name}` : ""}`);
    } catch (err) {
      showToast(err.message || "Could not start the meeting", true);
      throw err;
    }
  }

  async function finishAdHocMeeting(taskId, colleagueId, interaction, context) {
    try {
      const updated = await api.finishAdHocMeeting(taskId, colleagueId, interaction, context);
      mergeTask(updated);
      setCompletingTask(null);
      showToast("Ad hoc meeting completed");
    } catch (err) {
      showToast(err.message || "Could not complete the meeting", true);
      throw err;
    }
  }

  async function logManualHelp(direction, colleagueId, seconds, context) {
    try {
      await api.createHelpEvent(colleagueId, direction, seconds, "manual", false, context);
      setShowManualHelp(false);
      showToast(direction === "helped" ? "Logged, thanks for helping out" : "Logged, glad you got help");
      const refreshed = await api.getTasks();
      setTasks(refreshed);
    } catch (err) {
      showToast(err.message || "Could not log that, please try again", true);
      throw err;
    }
  }

  async function recoverForgottenTimeBatch(allocations, recoveredSeconds, eligibleWindows = null) {
    const token = getToken();
    const response = await fetch("/api/tasks/recover-time/batch", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({
        total_seconds: recoveredSeconds,
        allocations,
        window_end_at: new Date((forgotToTrackWindowEndMsRef.current || Date.now()) + clockOffsetRef.current).toISOString(),
        recovery_windows: Array.isArray(eligibleWindows || forgotToTrackWindowsRef.current)
          ? (eligibleWindows || forgotToTrackWindowsRef.current).map((w) => ({
              start: new Date(w.start + clockOffsetRef.current).toISOString(),
              end: new Date(w.end + clockOffsetRef.current).toISOString(),
            }))
          : undefined,
      }),
    });
    if (!response.ok) {
      throw new Error("ClockBook couldn't recover this time. Refresh and try again.");
    }
    return response.json();
  }

  async function createTasks(payloads, startImmediately = false) {
    const created = [];
    for (const payload of payloads) {
      const task = await api.createTask(payload);
      created.push(task);
    }
    let finalTasks = created;
    let recoveredTask = null;
    let recoveredGapMs = null;
    if (forgotToTrackGapMsRef.current != null && created.length > 0) {
      const gapMs = forgotToTrackGapMsRef.current;
      const recoveredSeconds = Math.max(1, Math.floor(gapMs / 1000));
      recoveredGapMs = gapMs;
      try {
        const updatedTasks = await recoverForgottenTimeBatch(
          [{ task_id: created[0].id, seconds: recoveredSeconds }],
          recoveredSeconds,
        );
        const recovered = updatedTasks[0];
        if (recovered) {
          finalTasks = [recovered, ...created.slice(1)];
          recoveredTask = recovered;
        }
        forgotToTrackGapMsRef.current = null;
        forgotToTrackWindowEndMsRef.current = null;
        forgotToTrackWindowsRef.current = null;
        clearPendingForgottenRecovery();
      } catch (err) {
        // Keep the unresolved recovery intact so the user can retry it from the allocation flow.
        showToast("ClockBook couldn't recover this time. Refresh and try again.", true);
        setShowForgottenRecovery(true);
      }
    } else {
      forgotToTrackWindowEndMsRef.current = null;
      forgotToTrackWindowsRef.current = null;
    }
    setTasks((prev) => [...finalTasks, ...prev]);
    setShowNewTask(false);
    if (recoveredTask) {
      showToast(`Successfully recovered ${niceDuration(recoveredGapMs)} and added it to ${recoveredTask.name}.`);
      if (startImmediately) continueAfterSuccessfulRecovery(recoveredTask);
    } else if (startImmediately && finalTasks.length === 1) {
      requestStart(finalTasks[0]);
    }
  }

  async function trackMeetingAsTask({ clientId = null, internal = false } = {}) {
    if (sleepAlertRef.current || isScreenLockedRef.current) {
      const message = "Resolve the time-away check before starting a meeting timer.";
      showToast(message, true);
      throw new Error(message);
    }
    if (idleNoTrackAlertRef.current || showForgottenRecovery || forgotToTrackGapMsRef.current != null) {
      const message = "Resolve the forgotten-time recovery before starting a meeting timer.";
      showToast(message, true);
      throw new Error(message);
    }
    // A deferred prompt may have been raised before recovery resumed another
    // timer. Use the live running task, never the stale captured snapshot.
    const { summary, meetingId } = meetingTrackPrompt;
    const token = getToken(), memberId = currentUser?.id;
    const sameSession = () => token === getToken() && memberId === currentUserRef.current?.id;
    const requireSession = () => { if (!sameSession()) throw new Error("Your session changed. Open the meeting again."); };
    const existingTask = runningTaskRef.current || null;
    const client = clientId ? clients.find((c) => c.id === clientId) : null;
    try {
      requireSession();
      if (existingTask?.id && await pauseTask(existingTask.id) !== true) throw new Error("Could not confirm that the current timer paused.");
      requireSession();
      const created = await api.createTask({
        client_id: internal ? "" : (client ? client.id : ""),
        client_name: internal ? "" : (client ? client.name : ""),
        name: summary,
        task_type: internal ? "Non-billable: Colleague Meeting" : "",
        source_calendar_event_id: meetingId || null,
      });
      requireSession();
      setTasks((prev) => [created, ...prev]);
      if (await startTask(created.id, null) !== true) throw new Error("Could not confirm that the meeting timer started.");
      requireSession();
      showToast(internal ? `Now tracking internal meeting "${summary}"` : `Now tracking "${summary}"`);
      return true;
    } catch (err) {
      if (sameSession()) {
        showToast(err.message, true);
        setMeetingTrackPrompt(null);
      }
      throw err;
    }
  }

  async function refreshTemplates() {
    const t = await api.getTemplates();
    setTemplates(t);
  }

  async function addTemplate(field, name, category = "") {
    await api.createTemplate(field, name, category);
    await refreshTemplates();
  }
  async function renameTemplate(id, field, name, category = "") {
    const current = templates.find((t) => t.id === id);
    await api.updateTemplate(id, field, name, category, current?.version || 1);
    await refreshTemplates();
  }
  async function deleteTemplate(id) {
    await api.deleteTemplate(id);
    await refreshTemplates();
  }
  async function addTemplateTask(templateId, task) {
    await api.addTemplateTask(templateId, task);
    await refreshTemplates();
  }
  async function updateTemplateTask(templateId, taskId, task) {
    const template = templates.find((t) => t.id === templateId);
    const current = template?.tasks?.find((t) => t.id === taskId);
    await api.updateTemplateTask(templateId, taskId, task, current?.version || 1);
    await refreshTemplates();
  }
  async function deleteTemplateTask(templateId, taskId) {
    await api.deleteTemplateTask(templateId, taskId);
    await refreshTemplates();
  }
  async function moveTemplateTask(templateId, taskId, direction) {
    const template = templates.find((t) => t.id === templateId);
    if (!template) return;
    const ids = template.tasks.map((t) => t.id);
    const from = ids.indexOf(taskId);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= ids.length) return;
    [ids[from], ids[to]] = [ids[to], ids[from]];
    await api.reorderTemplateTasks(templateId, ids);
    await refreshTemplates();
  }

  // Only calendar meeting UI yields to the existing Away/recovery and
  // timer-resume workflows. Their own ordering remains unchanged.
  const meetingPopupsBlocked = meetingPromptBlocked({
    away: sleepAlert, recoveryAlert: idleNoTrackAlert, recoveryDialog: showForgottenRecovery || showForgottenRecoveryPreview,
    recoveryGap: forgotToTrackGapMsRef.current, newTask: showNewTask, locked: isScreenLockedRef.current,
    resumeCount: startCountPrompt, timerPending: timerActionPending, completion: completingTask,
  });
  // The notification remains delivered and persisted even while hidden.
  // Expire a pending reminder after its scheduled meeting ends, but preserve
  // an already chosen meeting's picker (including manual calendar tracking).
  const staleMeetingAlert = !!meetingAlert && (meetingReminderExpired(meetingAlert, now) ||
    (!!currentUser && !!meetingAlert.memberId && (meetingAlert.memberId !== currentUser.id || meetingAlert.tenantId !== currentUser.tenant_id)));
  useEffect(() => {
    if (staleMeetingAlert) clearMeetingAlert();
  }, [staleMeetingAlert, meetingAlert]);

  // Pilot-only instance of the existing NewTaskModal. Never interrupt existing
  // workflows or recovery, and require a fresh verified client for writes.
  const karbonFormBlocked = authState !== "ready" || !currentUser || dataLoading || !!loadError || duplicateTabBlocked ||
    !currentUser?.timezone_name?.trim() || showNewTask || showGuidedTour || showForgottenRecovery ||
    showForgottenRecoveryPreview || forgotToTrackGapMsRef.current != null || !!sleepAlert || !!idleNoTrackAlert ||
    !!meetingAlert || !!meetingTrackPrompt || !!startCountPrompt || !!completingTask || !!timerActionPending ||
    showQuickMeeting || showAdHocMeeting || showManualHelp || showLearningDevelopmentTask || showAddMember || showManualAddMember;
  // The native companion never receives the browser token, role or general API access.
  const quickSwitchToken = getToken();
  const quickSwitchPriorDay = task => {
    const stamp = Date.now() + clockOffsetRef.current;
    const zone = currentUser?.timezone_name;
    const today = workDateKeyInTimeZone(stamp, zone);
    return (task.segments || []).some(seg => {
      const start = Date.parse(seg.start), end = seg.end ? Date.parse(seg.end) : stamp;
      return Number.isFinite(start) && Number.isFinite(end) && Math.min(stamp, end) > start &&
        workDateKeyInTimeZone(start, zone) < today;
    });
  };
  const quickSwitch = useQuickSwitch({
    scope: authState === "ready" && !duplicateTabBlocked && currentUser && activeWorkspaceId && !dataLoading && !loadError
      ? JSON.stringify([activeWorkspaceId, currentUser.id, effectiveRole, localTabIdRef.current]) : "",
    rememberScope: authState === "ready" && !duplicateTabBlocked && currentUser && activeWorkspaceId && !dataLoading && !loadError
      ? JSON.stringify([activeWorkspaceId, currentUser.id, effectiveRole]) : "",
    token: quickSwitchToken,
    canConnect: () => !!quickSwitchToken && getToken() === quickSwitchToken && !duplicateTabBlocked && authState === "ready",
    ready: () => !isScreenLockedRef.current && !karbonFormBlocked && !karbonFormPreview && !sleepAlertRef.current &&
      !idleNoTrackAlertRef.current && !timerActionPendingRef.current &&
      forgotToTrackGapMsRef.current == null && !document.querySelector(".cb-overlay") &&
      karbonLocalStatusRef.current?.("preflight") === "ready",
    read: async (query, refresh, stillCurrent) => {
      if (refresh) {
        const fresh = await api.getTasksForTimerReconcile();
        if (!stillCurrent()) return null;
        setTasks(fresh);
        return quickSwitchRows(fresh, currentUser.id, userLocalClock(new Date(), currentUser.timezone_name).dayKey,
          query, taskClientLabel, taskDisplayHeading, matchesDashboardSearch, t => elapsedSeconds(t, Date.now() + clockOffsetRef.current), quickSwitchPriorDay);
      }
      return quickSwitchRows(tasksRef.current, currentUser.id, userLocalClock(new Date(), currentUser.timezone_name).dayKey,
        query, taskClientLabel, taskDisplayHeading, matchesDashboardSearch, t => elapsedSeconds(t, Date.now() + clockOffsetRef.current), quickSwitchPriorDay);
    },
    act: async (row, runningId, runningSegment, stillCurrent) => {
      const permission = await navigator.permissions?.query({name:"idle-detection"});
      if (permission?.state !== "granted" || !stillCurrent()) return false;
      const fresh = await api.getTasksForTimerReconcile();
      if (!stillCurrent() || !checkPilotLocalLease(localStorage, localLeaseKeyRef.current, localTabIdRef.current, "renew")) return false;
      const task = fresh.find(t => t.id === row.id);
      const active = fresh.find(t => t.owner_id === currentUser.id && t.status === "running");
      if (!quickSwitchEligible(task, currentUser.id, userLocalClock(new Date(), currentUser.timezone_name).dayKey) ||
          task.status !== row.status || (task.status !== "running" && quickSwitchPriorDay(task)) || (task.segments?.at(-1)?.start || null) !== row.segment ||
          (active?.id || null) !== runningId || (active?.segments?.at(-1)?.start || null) !== runningSegment || !stillCurrent()) return false;
      setTasks(fresh);
      const payload = {task_id: task.id, expected_status: row.status, expected_segment_start: row.segment, expected_running_id: runningId, expected_running_segment_start: runningSegment};
      return task.status === "running" ? await pauseTask(task.id, undefined, payload) : await startTask(task.id, null, payload);
    },
  });
  karbonFormOpenRef.current = (metadata, workKey, taskContext) => {
    if (karbonFormBlocked || karbonFormPreview || sleepAlertRef.current || forgotToTrackGapMsRef.current != null ||
        document.querySelector(".cb-overlay")) return false;
    const candidates = metadata.match === "matched" && metadata.client_code ? clients.filter(c =>
      String(c.code || "").trim().toUpperCase() === metadata.client_code &&
      c.name === metadata.clockbook_client_name) : [];
    const mappedTasks = Array.isArray(taskContext?.mapped_tasks) ? taskContext.mapped_tasks.filter(t =>
      typeof t?.id === "string" && typeof t.name === "string" && typeof t.status === "string") : [];
    setKarbonFormPreview({title: metadata.title, clientId: candidates.length === 1 ? candidates[0].id : "",
      memberId: currentUser.id, workspaceId: activeWorkspaceId, expires: Date.now() + 120000,
      workKey, mappedTasks, mappingBlocked: taskContext?.mapping_blocked === true,
      templatePolicy: taskContext?.template_policy || null,
      setupAllowed: taskContext?.setup_allowed === true,
      clientMatch: metadata.match, clientCode: metadata.client_code, clientName: metadata.karbon_client_name,
      mappingRevision: typeof taskContext?.mapping_revision === "string" && /^[a-f0-9]{64}$/.test(taskContext.mapping_revision) ? taskContext.mapping_revision : null,
      writable: taskContext?.writable === true && candidates.length === 1 && /^[A-Za-z0-9_-]{1,128}$/.test(workKey || "")});
    return true;
  };
  karbonFormActionRef.current = {
    context: karbonFormPreview,
    ready: !karbonFormBlocked && !sleepAlertRef.current && !idleNoTrackAlertRef.current && !timerActionPendingRef.current && forgotToTrackGapMsRef.current == null,
    memberId: currentUser?.id, workspaceId: activeWorkspaceId, requestStart, pauseTask, setCompletingTask,
  };
  function karbonControlsClient(metadata) {
    if (metadata?.match !== "matched" || !metadata.client_code) return null;
    const matched = clients.filter(c => String(c.code || "").trim().toUpperCase() === metadata.client_code && c.name === metadata.clockbook_client_name);
    return matched.length === 1 ? matched[0] : null;
  }
  function readKarbonControls(metadata, workKey, context) {
    if (karbonFormBlocked || karbonFormPreview || sleepAlertRef.current || forgotToTrackGapMsRef.current != null || document.querySelector(".cb-overlay")) return null;
    const client = karbonControlsClient(metadata);
    const asOf = Date.now();
    if (!client || context?.writable !== true || context.mapping_blocked) return { tasks: [], writable: false, asOf };
    const mapped = Array.isArray(context.mapped_tasks) ? context.mapped_tasks.filter(t => t.status !== "submitted") : [];
    if (mapped.length > 50) return null;
    const rows = [];
    for (const entry of mapped) {
      const task = tasks.find(t => t.id === entry.id && t.owner_id === currentUser.id && t.client_id === client.id);
      if (!task || !["todo", "paused", "running", "submitted"].includes(task.status)) return null;
      rows.push({ id: task.id, name: task.name, status: task.status, elapsed: Math.floor(elapsedSeconds(task, asOf + clockOffsetRef.current)) });
    }
    return { tasks: rows, writable: !timerActionPendingRef.current && !karbonFormSubmitBusyRef.current, asOf };
  }
  async function runKarbonControlAction(metadata, workKey, context, request, isCurrent) {
    const token = getToken(), memberId = currentUser?.id, workspaceId = activeWorkspaceId;
    const client = karbonControlsClient(metadata);
    const valid = () => {
      const live = karbonControlsRef.current;
      return !!token && !!client && isCurrent() && getToken() === token && live?.memberId === memberId && live?.workspaceId === workspaceId && live.ready &&
        !timerActionPendingRef.current && !sleepAlertRef.current && !idleNoTrackAlertRef.current && forgotToTrackGapMsRef.current == null && !document.querySelector(".cb-overlay");
    };
    if (!valid() || karbonFormSubmitBusyRef.current || context?.writable !== true || context.mapping_blocked || !context.mapped_tasks?.some(t => t.id === request.taskId && t.status === request.expectedStatus)) return false;
    const permitted = request.action === "start" ? request.expectedStatus === "todo" : request.action === "resume" ? request.expectedStatus === "paused" : request.action === "pause" ? request.expectedStatus === "running" : request.action === "complete" && ["running", "paused"].includes(request.expectedStatus);
    if (!permitted) return false;
    karbonFormSubmitBusyRef.current = true;
    try {
      const freshTasks = await api.getTasksForTimerReconcile();
      const task = freshTasks.find(t => t.id === request.taskId && t.owner_id === memberId && t.client_id === client.id && t.status === request.expectedStatus);
      const permission = await navigator.permissions?.query({ name: "idle-detection" });
      if (!task || permission?.state !== "granted" || !valid()) return false;
      const live = karbonFormActionRef.current;
      setTasks(freshTasks);
      if (request.action === "complete") {
        setView("dashboard"); live.setCompletingTask(task); return "form";
      }
      if (request.action === "pause") { await live.pauseTask(task.id); return "requested"; }
      // Never trigger a browser permission prompt without a genuine app gesture.
      if ("Notification" in window && Notification.permission === "default" && !(task.tracks_number_label && task.start_count == null)) {
        return karbonFormOpenRef.current?.(metadata, workKey, context) === true ? "form" : false;
      }
      const needsCount = !!task.tracks_number_label && task.start_count == null;
      if (needsCount) { setView("dashboard"); }
      live.requestStart(task);
      return needsCount ? "form" : "requested";
    } catch (_) { return false; }
    finally { karbonFormSubmitBusyRef.current = false; }
  }
  karbonControlsRef.current = {
    memberId: currentUser?.id, workspaceId: activeWorkspaceId,
    ready: !karbonFormBlocked && !karbonFormPreview,
    read: readKarbonControls, act: runKarbonControlAction,
  };
  useEffect(() => {
    karbonPilotBridgeRef.current?.publishControls();
  }, [tasks, karbonFormBlocked, karbonFormPreview, timerActionPending, currentUser?.id, activeWorkspaceId]);

  // The employee explicitly clicks a control in the authenticated ClockBook form.
  // Recheck the approved work context and fetch the authoritative task before using
  // the unchanged dashboard operations. No external timer command is accepted.
  async function actOnKarbonMappedTask(event, taskId, action) {
    if (!event?.nativeEvent?.isTrusted || !["start", "resume", "pause", "complete"].includes(action)) return;
    const ctx = karbonFormPreview, token = getToken();
    const expected = { start: "todo", resume: "paused", pause: "running" }[action];
    const statusAllowed = status => action === "complete" ? ["paused", "running"].includes(status) : status === expected;
    const valid = () => {
      const live = karbonFormActionRef.current;
      return !!token && !!ctx?.writable && live?.context === ctx && live.ready && ctx.expires > Date.now() &&
        live.memberId === ctx.memberId && live.workspaceId === ctx.workspaceId && getToken() === token &&
        karbonLocalStatusRef.current?.("strict") === "ready";
    };
    if (!valid() || karbonFormSubmitBusyRef.current || !ctx.mappedTasks.some(t => t.id === taskId && statusAllowed(t.status))) return;
    karbonFormSubmitBusyRef.current = true;
    try {
      const permission = await navigator.permissions?.query({ name: "idle-detection" });
      if (permission?.state !== "granted" || !valid()) throw new Error("ClockBook is no longer ready. Reopen the work item.");
      const result = await api.checkKarbonPilotTaskContext(ctx.workKey);
      const freshContext = result?.task_context;
      if (result?.protocol !== 1 || result.available !== true || result.reason !== "available" ||
          freshContext?.writable !== true || freshContext.mapping_blocked ||
          freshContext.mapping_revision !== ctx.mappingRevision ||
          !freshContext.mapped_tasks?.some(t => t.id === taskId && statusAllowed(t.status)) || !valid())
        throw new Error("Work item or task state changed. Reopen the work item.");
      const freshTasks = await api.getTasksForTimerReconcile();
      const task = freshTasks.find(t => t.id === taskId && t.owner_id === ctx.memberId && t.client_id === ctx.clientId && statusAllowed(t.status));
      const currentPermission = await navigator.permissions?.query({ name: "idle-detection" });
      if (!task || currentPermission?.state !== "granted" || !valid()) throw new Error("Task state changed or ClockBook is unavailable. Reopen the work item.");
      const live = karbonFormActionRef.current;
      setTasks(freshTasks);
      setKarbonFormPreview(prev => prev === ctx ? null : prev);
      setView("dashboard");
      if (action === "pause") await live.pauseTask(task.id);
      else if (action === "complete") live.setCompletingTask(task);
      else live.requestStart(task);
    } catch (err) {
      if (getToken() === token && karbonFormActionRef.current?.workspaceId === ctx.workspaceId) showToast(err.message || "Task action unavailable.", true);
    } finally { karbonFormSubmitBusyRef.current = false; }
  }
  function openKarbonClientSetup(kind) {
    const ctx = karbonFormPreview;
    if (!ctx?.setupAllowed || ctx.mappingBlocked || karbonFormBlocked || ctx.expires <= Date.now() ||
        ctx.memberId !== currentUser?.id || ctx.workspaceId !== activeWorkspaceId || karbonLocalStatusRef.current?.("strict") !== "ready") return;
    if (kind === "client" ? ctx.clientMatch !== "not_found" || ctx.clientId : kind !== "bank" || !ctx.clientId || !ctx.writable) return;
    setKarbonClientSetup({kind, code: ctx.clientCode, name: ctx.clientName, memberId: ctx.memberId, workspaceId: ctx.workspaceId, key: Date.now()});
    setKarbonFormPreview(null);
    setView("clients");
  }
  useEffect(() => {
    if (karbonClientSetup && (view !== "clients" || authState !== "ready" || karbonClientSetup.memberId !== currentUser?.id || karbonClientSetup.workspaceId !== activeWorkspaceId)) setKarbonClientSetup(null);
  }, [karbonClientSetup, view, authState, currentUser?.id, activeWorkspaceId]);
  async function createKarbonTasks(payloads, startImmediately) {
    const ctx = karbonFormPreview;
    const submitToken = getToken();
    const validContext = () => {
      const live = karbonFormActionRef.current;
      return !!ctx?.writable && live?.context === ctx && live.ready && ctx.expires > Date.now() &&
        live.memberId === ctx.memberId && live.workspaceId === ctx.workspaceId && getToken() === submitToken &&
        karbonLocalStatusRef.current?.("strict") === "ready";
    };
    if (!validContext() || karbonFormSubmitBusyRef.current) throw new Error("ClockBook is no longer ready. Reopen the work item.");
    if (startImmediately && payloads.length !== 1) throw new Error("Select one task to add and start.");
    karbonFormSubmitBusyRef.current = true;
    let requestSent = false;
    try {
      const permission = await navigator.permissions?.query({ name: "idle-detection" });
      if (permission?.state !== "granted" || !validContext()) throw new Error("ClockBook monitoring is unavailable. Reopen the work item.");
      requestSent = true;
      const created = await api.createKarbonPilotTasks(ctx.workKey, payloads, ctx.mappingRevision);
      // A delayed response after logout/workspace change must not mutate the new UI.
      const live = karbonFormActionRef.current;
      if (getToken() !== submitToken || live?.memberId !== ctx.memberId || live?.workspaceId !== ctx.workspaceId) return;
      const currentPermission = await navigator.permissions?.query({ name: "idle-detection" }).catch(() => null);
      const latest = karbonFormActionRef.current;
      if (getToken() !== submitToken || latest?.memberId !== ctx.memberId || latest?.workspaceId !== ctx.workspaceId) return;
      const mayStart = currentPermission?.state === "granted" && validContext();
      setTasks(prev => [...created, ...prev.filter(t => !created.some(c => c.id === t.id))]);
      setKarbonFormPreview(prev => prev === ctx ? null : prev);
      setView("dashboard");
      if (startImmediately && mayStart && created.length === 1) latest.requestStart(created[0]);
      else if (startImmediately) showToast("Task added. Start it from your dashboard after resolving the current ClockBook workflow.", true);
      else showToast("Karbon task added to your dashboard.");
    } catch (err) {
      // No automatic retry: the server may have committed before a lost response.
      // The mapping uniqueness constraint prevents a duplicate on a later request.
      if (requestSent && getToken() === submitToken && karbonFormActionRef.current?.workspaceId === ctx.workspaceId) {
        try {
          const fresh = await api.getTasks();
          const latest = karbonFormActionRef.current;
          if (getToken() === submitToken && latest?.memberId === ctx.memberId && latest?.workspaceId === ctx.workspaceId) setTasks(fresh);
        } catch (_) {}
      }
      throw err;
    } finally { karbonFormSubmitBusyRef.current = false; }
  }
  useEffect(() => {
    if (!karbonFormPreview) return;
    if (karbonFormBlocked || karbonFormPreview.memberId !== currentUser?.id || karbonFormPreview.workspaceId !== activeWorkspaceId) {
      setKarbonFormPreview(null); return;
    }
    const timeout = setTimeout(() => setKarbonFormPreview(null), Math.max(0, karbonFormPreview.expires - Date.now()));
    return () => clearTimeout(timeout);
  }, [karbonFormPreview, karbonFormBlocked, currentUser?.id, activeWorkspaceId]);

  if (authState === "loading") {
    return <div className="cb-root" spellCheck={false}><AuthLoadingScreen /></div>;
  }
  if (authState === "invite" && invitationToken) {
    return <div className="cb-root" spellCheck={false}><InvitationAcceptScreen token={invitationToken} onAccepted={acceptInvitation} /></div>;
  }
  if (authState === "claim") {
    return <div className="cb-root" spellCheck={false}><ClaimScreen unclaimed={unclaimedMembers} onClaim={handleClaim} /></div>;
  }
  if (authState === "login") {
    return <div className="cb-root" spellCheck={false}><LoginScreen onLogin={handleLogin} now={now} /></div>;
  }
  if (authState !== "ready" || !currentUser) {
    return <div className="cb-root" spellCheck={false}><AuthLoadingScreen /></div>;
  }
  if (duplicateTabBlocked && authState === "ready" && currentUser) {
    return (
      <div className="cb-root" spellCheck={false}>
        <div className="cb-center-screen">
          <div className="cb-welcome" style={{ maxWidth: 520 }}>
            <div className="cb-welcome-title cb-serif">ClockBook is already open</div>
            <div className="cb-welcome-sub">Only one active ClockBook window is allowed per user. Use the existing tab, or move the active session to this tab.</div>
            <button
              className="cb-btn cb-btn-primary"
              style={{ width: "100%", justifyContent: "center", marginTop: 14 }}
              onClick={() => {
                try {
                  const key = localLeaseKeyRef.current;
                  if (key) localStorage.setItem(key, JSON.stringify({ tabId: localTabIdRef.current, expiresAt: Date.now() + 12000 }));
                } catch (_) {}
                setDuplicateTabBlocked(false);
                setLocalInstanceLeaseEpoch((v) => v + 1);
              }}
            >
              Use ClockBook in this tab instead
            </button>
          </div>
        </div>
      </div>
    );
  }
  if (dataLoading) {
    return <div className="cb-root" spellCheck={false}><LoadingScreen collapsed={readNavigation(pageScope).sidebarCollapsed} /></div>;
  }
  if (loadError) {
    return (
      <div className="cb-root" spellCheck={false}>
        <div className="cb-center-screen">
          <div className="cb-welcome">
            <div className="cb-welcome-title cb-serif">Cannot reach the server</div>
            <div className="cb-welcome-sub">{loadError}</div>
            <button className="cb-btn cb-btn-primary" style={{ width: "100%", justifyContent: "center" }} onClick={loadAll}>Try again</button>
          </div>
        </div>
      </div>
    );
  }
  if (!navigationReady) {
    return <div className="cb-root" spellCheck={false}><LoadingScreen collapsed={readNavigation(pageScope).sidebarCollapsed} /></div>;
  }
  if (authState === "ready" && currentUser && !(currentUser.timezone_name || "").trim()) {
    return <div className="cb-root" spellCheck={false}><InitialTimezoneModal currentUser={currentUser} onConfirm={confirmInitialTimezone} /></div>;
  }

  const recoveryEligibleWindows = eligibleRecoverySlices(forgotToTrackWindowsRef.current, tasks, effectiveCurrentUser.id, clockOffsetRef.current);
  return (
    <div className={`cb-root${view === "planner" ? " cb-planner-root" : ""}`} spellCheck={false}>
      <div className="cb-shell">
        <Sidebar key={pageScope} pageScope={pageScope} now={now} timezoneName={currentUser.timezone_name} view={view} setView={setView} isAdmin={isAdmin} isSuperAdmin={effectiveIsSuperAdmin} canViewReports={canViewReports} canManageWorkSchedules={canManageWorkSchedules} alwaysShowSettings={realIsSuperAdmin} karbonConnected={integrationStatus.karbon_connected} />
        <div className="cb-main">
          <TopBar
            currentUser={effectiveCurrentUser}
            onLogout={handleLogout}
            pinnedTask={myPinnedTask}
            now={now}
            onPause={() => myRunningTask && pauseTask(myRunningTask.id)}
            onResume={() => myPinnedTask && requestStart(myPinnedTask)}
            onComplete={() => myPinnedTask && setCompletingTask(myPinnedTask)}
            onQuickMeeting={() => setShowQuickMeeting(true)}
            onStartTour={restartGuidedTour}
            workspaces={workspaces}
            activeWorkspaceId={activeWorkspaceId}
            onSwitchWorkspace={switchWorkspace}
            realIsSuperAdmin={realIsSuperAdmin}
            demoViewMode={superAdminViewMode}
            showDemoModeControls={showDemoModeControls}
            onToggleDemoModeControls={toggleSuperAdminDemoControls}
            timerActionPending={timerActionPending}
            quickSwitchSetup={<QuickSwitchSetup connection={quickSwitch} openRequest={quickSwitchSetupRequest} />}
          />
          <McpEnrollmentNotice key={`${activeWorkspaceId}:${currentUser.id}`} workspaceId={activeWorkspaceId} memberId={currentUser.id}/>
          {"Notification" in window && Notification.permission === "default" && !alertsBannerDismissed && (
            <AlertsBanner onEnable={handleEnableAlerts} onDismiss={() => setAlertsBannerDismissed(true)} />
          )}
          <div className="cb-content" data-view={view}>
            {view === "dashboard" && (
              <Dashboard
                key={pageScope} pageScope={pageScope}
                tasks={tasks} now={now} currentUser={effectiveCurrentUser} members={members} pods={pods} isAdmin={isAdmin}
                forceSelfOnly={realIsSuperAdmin && superAdminViewMode === "member"}
                onStart={requestStart} onPause={pauseTask} onComplete={setCompletingTask}
                onDelete={deleteTask} onReassign={reassignTask} onReset={resetTask} onCorrectClient={correctTaskClient} onNewTask={() => setShowNewTask(true)}
                onAdHocMeeting={() => setShowAdHocMeeting(true)} onManualHelp={() => setShowManualHelp(true)} onLearningDevelopment={() => setShowLearningDevelopmentTask(true)}
                clients={clients} templates={templates} roles={roles} taskTypes={taskTypes} bankAccounts={bankAccounts}
                onCreateTasks={createTasks}
                workspaceLogo={(workspaces.find(w => w.id === activeWorkspaceId) || {}).logo_data_url || ""}
                workspaceId={activeWorkspaceId}
                timerActionPending={timerActionPending}
                calamariConnected={integrationStatus.calamari_connected}
                personalUtilisation={personalUtilisation}
                tourOpen={showGuidedTour}
                demoAdmin={realIsSuperAdmin && effectiveRole === "admin"}
              />
            )}
            {seasonalPreview === "snow" && <SnowfallPreview onClose={() => setSeasonalPreview(null)}/>}
            {seasonalPreview && seasonalPreview !== "snow" && <SeasonalCelebration occasion={seasonalPreview} name={(currentUser.name || "there").trim().split(/\s+/)[0]} logo={(workspaces.find(w => w.id === activeWorkspaceId) || {}).logo_data_url || ""} onClose={() => setSeasonalPreview(null)}/>}
            {birthdayPreview && <BirthdayCelebration firstName={(currentUser.name || "there").trim().split(/\s+/)[0]} onClose={() => setBirthdayPreview(false)} workspaceLogo={(workspaces.find(w => w.id === activeWorkspaceId) || {}).logo_data_url || ""} />}
            {view === "workweek" && !integrationStatus.loaded && <PlannerLoadingSkeleton pageScope={pageScope}/>}
            {view === "workweek" && integrationStatus.loaded && <Workweek mcpProposalsAvailable={integrationStatus.mcp_proposals_available === true && effectiveCurrentUser.id === currentUser.id} pageScope={pageScope} timerRunning={Boolean(myRunningTask)} timerPending={Boolean(timerActionPending)} onStartTask={effectiveCurrentUser.id===currentUser.id&&effectiveRole===currentUser.role?(task)=>{const live=tasks.find(t=>t.id===task.id);if(!live||live.owner_id!==currentUser.id||!["todo","paused"].includes(live.status)||live.execution_date!==userLocalClock(new Date(),currentUser.timezone_name||"UTC").dayKey){showToast("This task is no longer available to start today. Refresh Planner.",true);return;}requestStart(live);}:null} onNewTask={context=>setShowNewTask(context?{plannerContext:context}:"planner")} karbonEnabled={integrationStatus.karbon_planner_enabled === true} onKarbonUnavailable={loadIntegrationStatus} clients={clients} onKarbonImported={mergeKarbonPlannerTasks} onKarbonRefreshTasks={refreshKarbonPlannerTasks}
                renderKarbonTaskForm={({formKey,preview,planLabel,batchProgress,onClose,onCreate,onSkip}) => <NewTaskModal key={formKey}
                  clients={clients} templates={templates} members={members} bankAccounts={bankAccounts} roles={roles} taskTypes={taskTypes} currentUser={effectiveCurrentUser}
                  karbonPreview={preview} karbonPlanning karbonPlanLabel={planLabel} karbonBatchProgress={batchProgress} onKarbonSkip={onSkip} onClose={onClose} onCreate={onCreate}
                  onAddClient={async()=>{throw new Error("Link an existing client before planning Karbon work");}}/>} periodLabel={taskPeriodContext} timeLabel={t=>formatHM(elapsedSeconds(t,now))} trackedSeconds={t=>elapsedSeconds(t,now)} key={`${activeWorkspaceId}:${effectiveCurrentUser.id}:${effectiveRole}`} tasks={tasks} members={members} currentUser={effectiveCurrentUser} now={now} isAdmin={isAdmin} onRefreshTasks={refreshTasks} onTaskUpdate={mergeWorkweekPlanningTask}/>}
            {view === "planner" && isAdmin && <Planner key={`${activeWorkspaceId}:${effectiveCurrentUser.id}`} clients={clients} templates={templates} members={members} currentUser={effectiveCurrentUser} roles={roles} taskTypes={taskTypes} bankAccounts={bankAccounts} isAdmin={isAdmin} onRefreshTasks={refreshTasks}/> }
            {view === "templates" && (
              <Templates
                templates={templates} isAdmin={isAdmin} roles={roles} taskTypes={taskTypes} trackedMetrics={trackedMetrics}
                onAddTask={addTemplateTask} onUpdateTask={updateTemplateTask} onDeleteTask={deleteTemplateTask} onMoveTask={moveTemplateTask}
                onDeleteTemplate={deleteTemplate} onAddTemplate={addTemplate} onRenameTemplate={renameTemplate}
              />
            )}
            {view === "clients" && (
              <Clients
                key={karbonClientSetup && karbonClientSetup.memberId === currentUser?.id && karbonClientSetup.workspaceId === activeWorkspaceId ? `karbon-${karbonClientSetup.key}` : "clients"}
                karbonSetup={karbonClientSetup && karbonClientSetup.memberId === currentUser?.id && karbonClientSetup.workspaceId === activeWorkspaceId ? karbonClientSetup : null}
                clients={clients} tasks={tasks} bankAccounts={bankAccounts} pods={pods} isAdmin={isAdmin} canAssignPod={realIsSuperAdmin && superAdminViewMode === "super_admin"} onAssignPod={assignClientPod}
                onAdd={addClient} onImport={importClients} onUpdate={updateClient} onDelete={deleteClient} onAddAccount={addBankAccount} onDeleteAccount={deleteBankAccount}
                onMergeClients={mergeClients}
              />
            )}
            {view === "calendar" && (
              <CalendarPage
                onConnectCalendar={connectGoogleCalendar}
                onQuickMeeting={() => setShowQuickMeeting(true)}
                onTrackMeeting={(event) => {
                  setMeetingTrackPrompt({
                    task: runningTaskRef.current || null,
                    summary: event?.summary || "Calendar meeting",
                    meetingId: event?.id || null,
                    raisedAt: Date.now(),
                  });
                }}
                members={collaborationMembers}
                currentUser={effectiveCurrentUser}
              />
            )}
            {view === "work-schedules" && canManageWorkSchedules && (
              <section className="cb-work-schedules-page">
                <div className="cb-page-head">
                  <div>
                    <div className="cb-page-title cb-serif">Work schedules &amp; holidays</div>
                    <div className="cb-page-sub">Manage working hours, breaks, public holidays and employee assignments.</div>
                  </div>
                </div>
                <div className="cb-tmpl-card" style={SETTINGS_BODY_STYLE}>
                  <WorkScheduleSettings key={`work-schedules:${pageScope}:${superAdminViewMode}`} demoAdmin={realIsSuperAdmin && effectiveRole === "admin"} timezone={currentUser.timezone_name}/>
                </div>
              </section>
            )}
            {view === "insights" && (
              <InsightsView
                members={members} currentUser={effectiveCurrentUser} isAdmin={isAdmin}
                forceSelfOnly={realIsSuperAdmin && superAdminViewMode === "member"} pods={pods}
                calamariConnected={integrationStatus.calamari_connected}
              />
            )}
            {view === "export" && (
              <ExportView
                members={members} clients={clients} pods={pods} isAdmin={isAdmin}
                currentUser={effectiveCurrentUser}
                forceSelfOnly={realIsSuperAdmin && superAdminViewMode === "member"}
                onTogglePushed={togglePushed} onDeleteTask={deleteTask}
              />
            )}
            {view === "reconcile" && integrationStatus.karbon_connected && (
              <KarbonReconciliationView
                members={members} currentUser={effectiveCurrentUser} isAdmin={isAdmin}
                forceSelfOnly={realIsSuperAdmin && superAdminViewMode === "member"} pods={pods}
                showLoginToShutdown={effectiveIsSuperAdmin}
              />
            )}
            {view === "learning" && (
              <LearningDevelopmentView currentUser={effectiveCurrentUser} members={members} categories={learningCategories} />
            )}
            {view === "staff" && (
              <StaffView
                members={members} currentUser={effectiveCurrentUser} isAdmin={isAdmin}
                isDemoAdminMode={realIsSuperAdmin && effectiveRole === "admin"}
                staffUtilisationHistory={staffUtilisationHistory}
                onAddMember={() => setShowAddMember(true)} onManualAddMember={() => setShowManualAddMember(true)} invitationRefreshKey={invitationRefreshKey} onChangeRole={changeMemberRole}
                onChangeCapacity={changeMemberCapacity}
                onChangeTimezone={changeMemberTimezone}
                onChangeWorkArrangement={changeMemberWorkArrangement}
                onSetCredentials={setMemberCredentials} onDeleteMember={deleteMember}
                onConnectCalendar={connectGoogleCalendar} onDisconnectCalendar={disconnectGoogleCalendar}
                pods={pods} onAssignPod={assignMemberPod}
                onConnectSlack={connectSlack} onDisconnectSlack={disconnectSlack} onTestSlack={testSlack}
                onChangeNotificationChannel={updateNotificationChannel}
              />
            )}
            {view === "reports" && canViewReports && <SuperAdminReportsView demoAdmin={realIsSuperAdmin && effectiveRole === "admin"} members={reportMembers} pods={pods} clients={clients} realIsSuperAdmin={realIsSuperAdmin && superAdminViewMode === "super_admin"} allowedModes={allowedReportModes} />}
            {view === "settings" && (isAdmin || realIsSuperAdmin) && (
              <SettingsView
                templates={templates} roles={roles} taskTypes={taskTypes} trackedMetrics={trackedMetrics} learningCategories={learningCategories}
                onAddRole={addRole} onDeleteRole={deleteRole} onAddTaskType={addTaskType} onUpdateTaskTypeBilling={updateTaskTypeBilling} onUpdateTaskTypePeriod={updateTaskTypePeriod} onDeleteTaskType={deleteTaskType}
                onAddTrackedMetric={addTrackedMetric} onDeleteTrackedMetric={deleteTrackedMetric}
                onAddLearningCategory={addLearningCategory} onUpdateLearningCategory={updateLearningCategory}
                pods={pods} isSuperAdmin={effectiveIsSuperAdmin} onAddPod={addPod} onDeletePod={deletePodHandler}
                members={members} currentUser={effectiveCurrentUser} onChangeInsightsPermission={changeMemberInsightsPermission} onChangeAdditionalPermissions={changeMemberAdditionalPermissions}
                realIsSuperAdmin={realIsSuperAdmin} viewMode={superAdminViewMode} onViewModeChange={changeSuperAdminViewMode}
                effectiveIsAdmin={isAdmin} showDemoModeControls={showDemoModeControls}
                demoAdminPermissions={demoAdminPermissions} onChangeDemoAdminPermissions={changeDemoAdminPermissions}
                workspaces={workspaces}
                activeWorkspaceId={activeWorkspaceId}
                onSwitchWorkspace={switchWorkspace}
                onWorkspaceCreated={workspaceCreated}
                onBrandingUpdated={loadWorkspaces}
                integrationStatus={integrationStatus}
                onIntegrationChanged={loadIntegrationStatus}
                onTestForgottenRecovery={() => setShowForgottenRecoveryPreview(true)}
                onPreviewBirthday={() => setBirthdayPreview(true)}
                onPreviewSeasonal={setSeasonalPreview}
              />
            )}
          </div>
        </div>
      </div>

      {showGuidedTour && (
        <GuidedTour
          onClose={closeGuidedTour}
          onSetNewTaskOpen={setShowNewTask}
          calendarConnected={!!currentUser.google_calendar_connected}
          karbonConnected={!!integrationStatus.karbon_connected}
          personalUtilisationVisible={!!(personalUtilisation?.enabled && personalUtilisation?.data?.today && personalUtilisation?.data?.week)}
          automationsVisible={isAdmin}
          quickSwitchVisible={isWindowsQuickSwitchPlatform(navigator)}
          onOpenQuickSwitch={openQuickSwitchFromTour}
          onConnectCalendar={connectGoogleCalendar}
          onRequestNotifications={requestBrowserNotifications}
        />
      )}

      {showQuickMeeting && (
        <QuickMeetingModal
          members={collaborationMembers} currentUser={currentUser} clients={clients}
          calendarConnected={!!currentUser.google_calendar_connected}
          onClose={() => setShowQuickMeeting(false)} onCreate={createQuickMeeting}
          onReconnectCalendar={connectGoogleCalendar}
        />
      )}
      {showAdHocMeeting && (
        <AdHocMeetingModal
          members={collaborationMembers} currentUser={effectiveCurrentUser}
          onClose={() => setShowAdHocMeeting(false)} onStart={startAdHocMeeting}
        />
      )}
      {showLearningDevelopmentTask && (
        <LearningDevelopmentTaskModal
          roles={roles}
          onClose={() => setShowLearningDevelopmentTask(false)}
          onCreate={createLearningDevelopmentTask}
        />
      )}
      {showManualHelp && (
        <ManualHelpModal
          members={collaborationMembers} currentUser={effectiveCurrentUser}
          onClose={() => setShowManualHelp(false)} onConfirm={logManualHelp}
        />
      )}
      {showForgottenRecoveryPreview && realIsSuperAdmin && superAdminViewMode === "super_admin" && (
        <ForgottenTimeRecoveryModal
          now={now}
          gapMs={30 * 60 * 1000}
          tasks={tasks}
          currentUser={effectiveCurrentUser}
          clients={clients} templates={templates} members={members} bankAccounts={bankAccounts}
          roles={roles} taskTypes={taskTypes}
          previewOnly={true}
          onClose={() => setShowForgottenRecoveryPreview(false)}
          onAddClient={async (name, code) => ({ id: `preview-client-${Date.now()}`, name, code })}
          onCreateRecoveryTask={async (payload) => ({
            id: `preview-task-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            ...payload,
            owner_id: effectiveCurrentUser.id,
            status: "todo",
            segments: [],
            note: "",
            created_at: new Date().toISOString(),
            submitted_at: null,
          })}
          onRecoverSplit={async (allocations) => {
            setShowForgottenRecoveryPreview(false);
            showToast(`Preview complete: ${allocations.length} allocation${allocations.length === 1 ? "" : "s"}. No time was recorded.`);
          }}
        />
      )}
      {showForgottenRecovery && forgotToTrackGapMsRef.current != null && !sleepAlert && (
        <ForgottenTimeRecoveryModal
          now={now}
          gapMs={recoveryEligibleWindows ? recoveryEligibleWindows.reduce((acc,w) => acc + (w.end-w.start), 0) : forgotToTrackGapMsRef.current}
          tasks={tasks}
          currentUser={effectiveCurrentUser}
          clients={clients} templates={templates} members={members} bankAccounts={bankAccounts}
          roles={roles} taskTypes={taskTypes} onAddClient={addClient}
          // A confirmed forgotten-time recovery is action-required. The live modal is intentionally
          // non-dismissible; preview mode keeps its own normal close behavior above.
          onClose={() => {}}
          onCreateRecoveryTask={async (payload) => {
            const created = await api.createTask(payload);
            setTasks((prev) => [created, ...prev]);
            return created;
          }}
          onRecoverSplit={async (allocations, recoveredSeconds) => {
            const updatedTasks = await recoverForgottenTimeBatch(allocations, recoveredSeconds, recoveryEligibleWindows);
            for (const updated of updatedTasks) mergeTask(updated);
            const recoveredGap = forgotToTrackGapMsRef.current;
            forgotToTrackGapMsRef.current = null;
            forgotToTrackWindowEndMsRef.current = null;
            forgotToTrackWindowsRef.current = null;
            clearPendingForgottenRecovery();
            setShowForgottenRecovery(false);
            const continueTask = updatedTasks[updatedTasks.length - 1];
            if (updatedTasks.length === 1 && continueTask) {
              showToast(`Successfully recovered ${niceDuration(recoveredGap)} and added it to ${continueTask.name}.`);
            } else {
              showToast(`Successfully recovered ${niceDuration(recoveredGap)} across ${updatedTasks.length} tasks.`);
            }
            continueAfterSuccessfulRecovery(continueTask);
          }}
        />
      )}
      {karbonFormPreview && !karbonFormBlocked && karbonFormPreview.memberId === currentUser?.id &&
        karbonFormPreview.workspaceId === activeWorkspaceId && Date.now() < karbonFormPreview.expires && (
        <NewTaskModal
          clients={clients} templates={templates} members={members} bankAccounts={bankAccounts}
          roles={roles} taskTypes={taskTypes} currentUser={effectiveCurrentUser}
          karbonPreview={karbonFormPreview} onClose={() => setKarbonFormPreview(null)}
          onCreate={createKarbonTasks}
          onKarbonExisting={() => { setKarbonFormPreview(null); setView("dashboard"); }}
          karbonLiveTasks={tasks.filter(t => t.owner_id === currentUser.id && t.client_id === karbonFormPreview.clientId)}
          karbonNow={now} onKarbonTaskAction={actOnKarbonMappedTask} onKarbonSetup={openKarbonClientSetup}
          onAddClient={async () => { throw new Error("Karbon pilot cannot create clients"); }}
        />
      )}
      {showNewTask && !sleepAlert && (
        <NewTaskModal initialPlanForLater={showNewTask === "planner"} plannerContext={showNewTask?.plannerContext||null}
          clients={clients} templates={templates} members={members} bankAccounts={bankAccounts}
          roles={roles} taskTypes={taskTypes} currentUser={effectiveCurrentUser}
          recoveringForgottenTime={forgotToTrackGapMsRef.current != null}
          onClose={() => {
            setShowNewTask(false);
            if (forgotToTrackGapMsRef.current != null) {
              // Returning from a new-task detour must not discard an unresolved recovery.
              setShowForgottenRecovery(true);
            }
          }} onCreate={createTasks} onAddClient={addClient}
        />
      )}
      {startCountPrompt && (
        <StartCountModal
          task={startCountPrompt}
          onClose={() => setStartCountPrompt(null)}
          onSubmit={async (count) => {
            await startTask(startCountPrompt.id, count);
            setStartCountPrompt(null);
          }}
        />
      )}
      {completingTask && completingTask.task_type === "Non-billable: Colleague Meeting" ? (
        <AdHocMeetingFinishModal
          task={completingTask} members={members} currentUser={currentUser}
          onClose={() => setCompletingTask(null)} onConfirm={finishAdHocMeeting}
        />
      ) : completingTask ? (
        <CompleteModal key={`${activeWorkspaceId}:${currentUser?.id}:${completingTask.id}`} task={completingTask} now={now} roles={roles} taskTypes={taskTypes} clients={clients} learningCategories={learningCategories} currentUser={currentUser} onClose={() => setCompletingTask(null)} onSubmit={submitCompletion} karbonCloseEnabled={integrationStatus.karbon_submit_close===true} />
      ) : null}
      {showAddMember && (
        <InviteMemberModal onClose={() => setShowAddMember(false)} onInvite={addTeammate} currentUser={effectiveCurrentUser} />
      )}
      {showManualAddMember && (effectiveCurrentUser?.role === "super_admin" || hasAdditionalPermission(effectiveCurrentUser, ACCESS_PERMISSION.ADD_STAFF_MANUALLY)) && (
        <ManualAddMemberModal onClose={() => setShowManualAddMember(false)} onAdd={addStaffManually} />
      )}
      {/*
        Time-away classification has first priority after return/unlock. Any existing forgotten-time
        recovery state remains intact behind it and resumes from the unlock boundary, but the user
        resolves the just-finished away period before returning to recovery or creating a task.
      */}
      {sleepAlert && (
        <SleepAlertModal
          alert={sleepAlert}
          recoveryPending={!!idleNoTrackAlert || showForgottenRecovery || forgotToTrackGapMsRef.current != null}
          members={collaborationMembers}
          currentUser={currentUser}
          onDismiss={clearAwayAlert}
          onResume={async () => {
            const taskToResume = sleepAlert.task || null;
            clearAwayAlert();
            if (taskToResume) setTimeout(() => requestStart(taskToResume), 0);
          }}
          onHelp={async (direction, colleagueId, seconds, isAdjusted, context) => {
            const inactivityEventId = sleepAlert.inactivityEventId || null;
            await logHelpEvent(direction, colleagueId, seconds, "sleep_alert", isAdjusted, context, inactivityEventId);
            clearAwayAlert();
          }}
        />
      )}
      {idleNoTrackAlert && !sleepAlert && noTrackSnoozeUntil <= Date.now() && !isScreenLockedRef.current && (
        <IdleNoTrackModal
          alert={idleNoTrackAlert}
          members={collaborationMembers}
          currentUser={currentUser}
          onSnooze={(snoozeMs) => {
            // Original ClockBook behaviour: snooze abandons the pending recovery
            // opportunity and starts a fresh countdown immediately. The notification
            // stays suppressed until expiry, but no pending reminder blocks timers.
            // Keep the workspace-scoped session persistence for the snooze expiry.
            setNoTrackSnoozeUntil(Date.now() + snoozeMs);
            setNoTrackCountdownStart(Date.now());
            noTrackHandledRef.current = false;
            idleNoTrackAlertRef.current = null;
            setIdleNoTrackAlert(null);
            try { sessionStorage.removeItem(NO_TRACK_PENDING_KEY); } catch (_) {}
          }}
          onStartNew={async (liveGapMs, includeLostTime = true, windowEndMs = Date.now(), recoveryWindows = []) => {
            forgotToTrackGapMsRef.current = includeLostTime ? liveGapMs : null;
            forgotToTrackWindowEndMsRef.current = includeLostTime ? windowEndMs : null;
            forgotToTrackWindowsRef.current = includeLostTime ? recoveryWindows : null;
            setNoTrackCountdownStart(Date.now());
            noTrackHandledRef.current = false;
            idleNoTrackAlertRef.current = null;
            setIdleNoTrackAlert(null);
            // Clear the source prompt synchronously before opening the recovery workflow so
            // an immediate refresh cannot restore both overlays at once.
            try { sessionStorage.removeItem(NO_TRACK_PENDING_KEY); } catch (_) {}
            if (includeLostTime) {
              savePendingForgottenRecovery(liveGapMs, windowEndMs, recoveryWindows);
              setShowForgottenRecovery(true);
            } else {
              clearPendingForgottenRecovery();
              setShowNewTask(true);
            }
          }}
          onHelp={async (direction, colleagueId, seconds, isAdjusted, context) => {
            await logHelpEvent(direction, colleagueId, seconds, "idle_prompt", isAdjusted, context);
            setNoTrackCountdownStart(Date.now());
            noTrackHandledRef.current = false;
            idleNoTrackAlertRef.current = null;
            setIdleNoTrackAlert(null);
          }}
        />
      )}
      {meetingAlert && !staleMeetingAlert && (
        <div style={meetingPopupsBlocked || meetingTrackPrompt ? {display:"none"} : undefined}>
          <MeetingAlertModal
            alert={{...meetingAlert, task: myRunningTask || null}}
            timezone={currentUser?.timezone_name}
            onDismiss={clearMeetingAlert}
            onPause={async () => {
              const running = runningTaskRef.current;
              if (running?.id) await pauseTask(running.id);
              clearMeetingAlert();
            }}
            onTrackMeeting={() => {
              setMeetingTrackPrompt({...meetingAlert, task: myRunningTask || null});
              clearMeetingAlert();
            }}
          />
        </div>
      )}
      {meetingTrackPrompt && (
        // Keep the picker mounted while it yields. This preserves the employee's
        // selections and busy state, including during its own timer transition.
        <div style={meetingPopupsBlocked ? {display:"none"} : undefined}>
          <MeetingClientPickerModal
            meetingSummary={meetingTrackPrompt.summary} clients={clients}
            joinHref={meetingTrackPrompt.meetUrl}
            onClose={() => setMeetingTrackPrompt(null)}
            onConfirm={trackMeetingAsTask}
          />
        </div>
      )}
      <LocalSpellcheckAssist />
      {currentUser&&<PlannerReminder key={activeWorkspaceId+":"+currentUser.id} user={currentUser} workspace={activeWorkspaceId} tasks={tasks} now={now} blocked={!!karbonFormBlocked||meetingPopupsBlocked||!!karbonFormPreview} canStart={effectiveRole===currentUser.role} onStart={requestStart} runningTask={myRunningTask}/>}
      {toast && <div className={`cb-toast ${toast.isError ? "error" : ""}`}>{toast.msg}</div>}
    </div>
  );
}
