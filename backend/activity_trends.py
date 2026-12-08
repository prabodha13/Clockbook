"""Read-only daily activity reporting. Does not change timer or audit calculations."""
from collections import defaultdict
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo


def zone_for(member):
    try:
        return ZoneInfo(member.timezone_name or 'Asia/Colombo')
    except Exception:
        return ZoneInfo('UTC')


def local_date(value, zone):
    return value.replace(tzinfo=timezone.utc).astimezone(zone).date()


def bounds(day, zone, start=time(0), end=None):
    def utc(d, t):
        return datetime.combine(d, t, tzinfo=zone).astimezone(timezone.utc).replace(tzinfo=None)
    return utc(day, start), utc(day, end) if end else utc(day + timedelta(days=1), time(0))


def overlap(a, b, c, d):
    return max(0, (min(b, d) - max(a, c)).total_seconds())


def union_seconds(ranges):
    merged = []
    for a, b in sorted((a, b) for a, b in ranges if b > a):
        if merged and a <= merged[-1][1]:
            merged[-1][1] = max(b, merged[-1][1])
        else:
            merged.append([a, b])
    return sum((b-a).total_seconds() for a,b in merged)


def parse(value):
    dt = datetime.fromisoformat(value.replace('Z', '+00:00'))
    return dt.astimezone(timezone.utc).replace(tzinfo=None) if dt.tzinfo else dt


def task_days(task, zone, now, manual_date=None):
    """Final adjusted task duration, attributed to actual segment days. Manual increments
    use the existing audit work date; reductions use the selected reduction date.
    Legacy ambiguous reductions are allocated oldest first and explicitly flagged.
    """
    days = defaultdict(lambda: [0.0, 0.0, 0.0])
    for seg in task.segments or []:
        try:
            a = parse(seg['start']); b = min(parse(seg['end']) if seg.get('end') else now, now)
        except (KeyError, TypeError, ValueError, AttributeError):
            continue
        while a < b:
            day = local_date(a, zone)
            _, end = bounds(day, zone)
            stop = min(end, b)
            days[day][int(seg.get('source') == 'forgotten_time_recovery')] += (stop-a).total_seconds()
            a = stop
    ambiguous = False
    if task.adjusted_seconds is not None:
        delta = max(float(task.adjusted_seconds), 0) - sum(sum(x) for x in days.values())
        if delta > 0:
            day = manual_date or (min(days) if days else local_date(task.created_at or task.submitted_at or now, zone))
            days[day][2] += delta
        elif delta < 0:
            remaining = -delta
            order = sorted(days)
            chosen = task.reduction_work_date
            if chosen in days:
                order.remove(chosen); order.insert(0, chosen)
            elif len(days) > 1:
                ambiguous = True
            for day in order:
                amount = min(remaining, days[day][0]); days[day][0] -= amount; remaining -= amount
            # Legacy overrides may predate the protection against reducing recovered time.
            if remaining > 0.001:
                ambiguous = True
                for day in order:
                    amount = min(remaining, days[day][1]); days[day][1] -= amount; remaining -= amount
            if chosen and remaining > 0.001:
                ambiguous = True
    return days, ambiguous


def inactivity_day(events, help_by_event, day, zone, *, windows=None, lunch_seconds=3600):
    """Observed daily session intervals; apply one flexible 60-minute allowance per day.
    Help duration without timestamps is conservatively deducted from eligible overlap.
    """
    if windows is None:
        windows = [bounds(day, zone)]
    away = []; locked = []; help_total = 0; lock_help = 0
    for e in events:
        pieces = [(max(e.started_at,a), min(e.ended_at,b)) for a,b in windows]
        seconds = sum(max(0,(b-a).total_seconds()) for a,b in pieces)
        if not seconds: continue
        away.extend(pieces)
        explained = min(seconds, help_by_event.get(e.id,0))
        # Prorate untimed help for events spanning multiple days/working intervals.
        duration = max((e.ended_at-e.started_at).total_seconds(), 1)
        explained = min(seconds, help_by_event.get(e.id,0)*seconds/duration)
        help_total += explained
        if e.kind == 'screen_locked':
            locked.extend(pieces); lock_help += explained
    raw = max(0, union_seconds(away)-help_total)
    raw_locked = min(raw, max(0, union_seconds(locked)-lock_help))
    # Apply the allowance once to total inactivity, first to non-lock time.
    # Locked time is a subset of reported inactivity, not an additional total.
    net = max(0, raw-lunch_seconds)
    return net, min(raw_locked, net)


def leave_interval(row):
    """Read documented Calamari timestamps; never guess an absent timezone."""
    try:
        if not row.get('startTime') or not row.get('endTime'):
            return None
        values = []
        for key in ('startTime', 'endTime'):
            dt = datetime.fromisoformat(row[key].replace('Z', '+00:00'))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=ZoneInfo(row['timeZone']))
            values.append(dt.astimezone(timezone.utc).replace(tzinfo=None))
        return tuple(values) if values[1] > values[0] else None
    except (ValueError, TypeError, KeyError, AttributeError, OSError):
        return None


def partial_day_schedule(day, zone, full_capacity, capacity, leave_ranges):
    """Return eligible windows and lunch allowance, or None for unverified timing.

    Short leave retains the flexible hour. For an edge-aligned half day, use
    the remaining half-day capacity anchored to the opposite office-day edge.
    Ambiguous schedules and overlapping/unknown leave remain unassessed.
    """
    if not leave_ranges or any(r is None for r in leave_ranges):
        return None
    a, b = bounds(day, zone, time(9), time(18))
    ranges = sorted((max(a,x), min(b,y)) for x,y in leave_ranges)
    if any(y <= x for x,y in ranges):
        return None
    unavailable = full_capacity - capacity
    duration = union_seconds(ranges)
    no_lunch = capacity <= full_capacity / 2 + 1
    if not no_lunch and abs(duration-unavailable) > 1:
        return None
    if no_lunch and not (unavailable-1 <= duration <= unavailable+3601):
        return None
    windows = []
    cursor = a
    for x,y in ranges:
        if x > cursor:
            windows.append((cursor,x))
        cursor = max(cursor,y)
    if cursor < b:
        windows.append((cursor,b))
    if no_lunch:
        remaining = union_seconds(windows)
        if remaining < capacity-1 or remaining > capacity+3601:
            return None
        if remaining > capacity+1:
            if len(windows) != 1:
                return None
            x,y = windows[0]
            if x == a:
                windows = [(x, x+timedelta(seconds=capacity))]
            elif y == b:
                windows = [(y-timedelta(seconds=capacity),y)]
            else:
                return None
        return windows, 0
    return windows, 3600


def session_windows(day, zone, session, schedule=None, leave_ranges=()):
    """Clip report inactivity to the observed session and local day, not office hours.

    Verified partial leave keeps its existing in-office working intervals and
    excludes approved leave even if it extends outside office hours.
    """
    if session is None:
        return []
    start, end = bounds(day, zone)
    a, b = max(start, session[0]), min(end, session[1])
    if b <= a:
        return []
    if schedule is None:
        return [(a, b)]
    office_start, office_end = bounds(day, zone, time(9), time(18))
    candidates = list(schedule) + [(a, office_start), (office_end, b)]
    windows = [(max(a,x), min(b,y)) for x,y in candidates if min(b,y)>max(a,x)]
    for x,y in leave_ranges:
        remaining = []
        for left,right in windows:
            if y <= left or x >= right:
                remaining.append((left,right))
            else:
                if left < x: remaining.append((left,x))
                if y < right: remaining.append((y,right))
        windows = remaining
    return windows


def utilisation_on(history, day, field="percentage"):
    valid = [r for r in history if r.effective_from <= day]
    return getattr(max(valid, key=lambda r:r.effective_from), field, None) if valid else None


BUILTIN_NON_BILLABLE_TYPES = frozenset({
    'non-billable: colleague support', 'helping/training', 'helping',
    'learning & development', 'non-billable: colleague meeting',
})


def billing_slot(task_type, billing):
    """Recognise reserved non-billable activities, then tenant settings and legacy billable labels.
    Unknown types remain unclassified.
    """
    name = (task_type or '').strip()
    if name.lower() in BUILTIN_NON_BILLABLE_TYPES:
        return 1
    if name in billing and billing[name] is not None:
        return 0 if billing[name] else 1
    if name.lower().startswith('billable:'):
        return 0
    return 2
