"""Effective-dated, tenant-owned schedule configuration and daily work windows."""
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo
import uuid
import planner_capacity as pc

KEY = "work_schedule_config_v1"
REMINDER_HORIZON_DAYS = 90


def empty():
    return {"schedules": {}, "calendars": {}, "assignments": {}}


def holiday_reminder_settings(config):
    return config.get("holiday_reminder", {"enabled": True, "working_days": 1})


def validate_reminder_settings(payload):
    if type(payload.get("enabled")) is not bool or type(payload.get("working_days")) is not int or payload["working_days"] not in (1, 3, 7):
        raise ValueError("Choose 1, 3 or 7 working days")
    return {"enabled": payload["enabled"], "working_days": payload["working_days"]}


def reminder_days(config, member_id, today):
    """Bounded local-date search; effective assignments may change inside it."""
    for i in range(REMINDER_HORIZON_DAYS + 1):
        day = today + timedelta(days=i)
        yield day, schedule_for(config, member_id, day)


def upcoming_holiday_announcements(config, member_id, today, calamari_entries=()):
    """Count the scheduled working days before each holiday (including today).
    Full holidays do not count as working days; a half holiday still does.
    Skip holidays on otherwise non-working days. Manual calendars replace,
    not augment, the Calamari source on each effective date.
    """
    policy = holiday_reminder_settings(config)
    if not policy["enabled"]:
        return []
    by_date = {}
    for row in calamari_entries:
        by_date.setdefault(row["date"], []).append(row)
    working_days = 0
    result = []
    for day, schedule in reminder_days(config, member_id, today):
        if working_days > policy["working_days"]:
            break
        working = bool(work_windows(schedule, day)) if schedule else day.weekday() < 5
        if not working:
            continue
        key = day.isoformat()
        manual = schedule and schedule.get("calendar_id")
        if manual:
            holiday = public_holiday(config, schedule, day)
            entries = [holiday] if holiday else []
        else:
            entries = by_date.get(key, [])
        for entry in entries:
            result.append({"date": key, "name": entry["name"], "duration": entry["duration"],
                           "source": "manual" if manual else "calamari",
                           "working_days_until": working_days})
        durations = {row["duration"] for row in entries}
        if "full" not in durations and not {"am", "pm"} <= durations:
            working_days += 1
    return result


def iso_day(value):
    if not isinstance(value, str):
        raise ValueError("A valid date is required")
    day = date.fromisoformat(value)
    if not date(1900, 1, 1) <= day <= date(2100, 12, 31) or day.isoformat() != value:
        raise ValueError("Invalid date")
    return day


def name(value):
    if not isinstance(value, str) or not 1 <= len(value.strip()) <= 120:
        raise ValueError("Enter a name (up to 120 characters)")
    return value.strip()


def minute(value):
    if type(value) is not int or not 0 <= value <= 1440:
        raise ValueError("Invalid time")
    return value


def validate_days(days):
    if not isinstance(days, list) or len(days) != 7:
        raise ValueError("Configure all seven days")
    result = []
    for row in days:
        if row is None:
            result.append(None)
            continue
        a, b = minute(row["start"]), minute(row["end"])
        if a >= b:
            raise ValueError("End time must follow start time (same day)")
        breaks = row.get("breaks", [])
        if not isinstance(breaks, list) or len(breaks) > 12:
            raise ValueError("At most 12 breaks per day")
        clean = sorted((minute(x[0]), minute(x[1])) for x in breaks if isinstance(x, list) and len(x) == 2)
        if len(clean) != len(breaks) or any(not a <= x < y <= b for x,y in clean):
            raise ValueError("Breaks must be within the working day")
        if any(clean[i][1] > clean[i+1][0] for i in range(len(clean)-1)):
            raise ValueError("Breaks cannot overlap")
        if sum(y-x for x,y in clean) >= b-a:
            raise ValueError("A working day must have some working time")
        paid = row.get("paid_breaks", [])
        if not isinstance(paid,list) or len(paid)>len(clean):
            raise ValueError("Paid breaks must match configured breaks")
        paid_pairs = []
        for pair in paid:
            if not isinstance(pair,list) or len(pair)!=2:
                raise ValueError("Invalid paid break")
            interval = (minute(pair[0]),minute(pair[1]))
            if interval not in clean or interval in paid_pairs:
                raise ValueError("Paid breaks must match configured breaks")
            paid_pairs.append(interval)
        saved = {"start": a, "end": b, "breaks": [list(x) for x in clean]}
        if paid_pairs:
            saved["paid_breaks"] = [list(x) for x in sorted(paid_pairs)]
        result.append(saved)
    return result


def effective(rows, day):
    key = day.isoformat()
    return max((r for r in rows if r["from"] <= key), key=lambda x:x["from"], default=None)


def schedule_for(config, member_id, day):
    assignment = effective(config["assignments"].get(member_id, []), day)
    if not assignment or not assignment["schedule_id"]:
        return None
    schedule = config["schedules"].get(assignment["schedule_id"])
    return effective(schedule["revisions"], day) if schedule else None


def work_windows(schedule, day):
    row = schedule["days"][day.weekday()]
    return pc.subtract_ranges([(row["start"], row["end"])], row["breaks"]) if row else []


def break_minutes(schedule, day):
    """Return paid and unpaid break minutes without changing working windows.
    Old schedules have no paid_breaks key, so their existing breaks remain unpaid.
    """
    row = schedule["days"][day.weekday()]
    if not row:
        return 0, 0
    paid = sum(b-a for a,b in row.get("paid_breaks", []))
    all_breaks = sum(b-a for a,b in row["breaks"])
    return paid, all_breaks-paid


def total(windows):
    return sum(b-a for a,b in windows)


def public_holiday(config, schedule, day):
    calendar = config["calendars"].get(schedule.get("calendar_id"))
    return calendar["entries"].get(day.isoformat()) if calendar else None


def holiday_windows(windows, holiday):
    if not holiday:
        return windows
    if holiday["duration"] == "full":
        return []
    # Half-day is half of NET scheduled work, not half of elapsed office time.
    left = total(windows)/2
    keep_first = holiday["duration"] == "pm"
    result = []
    for a,b in (windows if keep_first else reversed(windows)):
        length = min(left,b-a)
        if length > 0:
            result.append((a,a+length) if keep_first else (b-length,b))
        left -= length
    return sorted(result)


def daily(config, member_id, day):
    schedule = schedule_for(config, member_id, day)
    if schedule is None:
        return None
    windows = work_windows(schedule, day)
    holiday = public_holiday(config, schedule, day)
    return schedule, windows, holiday_windows(windows, holiday), holiday


def leave_windows(day, zone, windows, leave_minutes, ranges, full_windows=None):
    """Respect exact timed leave if it reconciles with approved duration.
    Unknown timing reduces quota conservatively and never exposes free slots.
    """
    full = total(windows)
    if not leave_minutes:
        return windows, full, True
    if ranges and all(r is not None for r in ranges):
        midnight = datetime.combine(day, datetime.min.time(), tzinfo=zone).astimezone(timezone.utc).replace(tzinfo=None)
        next_day = datetime.combine(day+timedelta(days=1), datetime.min.time(), tzinfo=zone).astimezone(timezone.utc).replace(tzinfo=None)
        def local_minute(dt):
            v = dt.replace(tzinfo=timezone.utc).astimezone(zone)
            return v.hour*60+v.minute+v.second/60
        blocked = [(0 if a<=midnight else local_minute(a), 1440 if b>=next_day else local_minute(b))
                   for a,b in ranges if a<next_day and b>midnight]
        if abs(pc.intersection_minutes(full_windows if full_windows is not None else windows, blocked)-leave_minutes)<=1:
            remaining = pc.subtract_ranges(windows, blocked)
            return remaining,total(remaining),True
    net = max(0,full-leave_minutes)
    return ([] if net==0 else windows),net,not full or leave_minutes>=total(full_windows if full_windows is not None else windows)


def is_break_event(config, member_id, start, end, zone):
    a,b = [dt.replace(tzinfo=timezone.utc).astimezone(zone) for dt in (start,end)]
    if a.date()!=b.date() or b<=a:
        return False
    schedule = schedule_for(config, member_id, a.date())
    if not schedule or schedule["timezone"]!=str(zone):
        return False
    row = schedule["days"][a.weekday()]
    return bool(row and any(x<=a.hour*60+a.minute+a.second/60 and
                            b.hour*60+b.minute+b.second/60<=y for x,y in row["breaks"]))


def new_id():
    return uuid.uuid4().hex


def schedule_usage(config, ident, today, live_members=None):
    """Classify deletion using every assignment, not just the visible staff list."""
    referenced = False
    for member_id, rows in config["assignments"].items():
        if not any(r["schedule_id"] == ident for r in rows):
            continue
        referenced = True
        if live_members is not None and member_id not in live_members:
            continue
        current = effective(rows, today)
        if (current and current["schedule_id"] == ident) or any(
                r["schedule_id"] == ident and r["from"] > today.isoformat() for r in rows):
            return "in_use"
    return "historical" if referenced else "unused"


def calendar_is_referenced(config, ident):
    """All schedule revisions, including archived schedules, retain their calendar."""
    return any(revision.get("calendar_id") == ident
               for schedule in config["schedules"].values()
               for revision in schedule["revisions"])


def mutate_catalogue(config, action, payload, today, live_members=None):
    """Only called after workspace-wide management authorization."""
    if action == "holiday_reminder":
        config["holiday_reminder"] = validate_reminder_settings(payload)
    elif action == "schedule":
        label = name(payload["name"])
        ident = payload.get("id") or new_id()
        existing = config["schedules"].get(ident)
        if payload.get("id") and not existing:
            raise ValueError("Schedule not found")
        if existing and existing.get("archived"):
            raise ValueError("Archived schedules cannot be edited")
        if not existing and len(config["schedules"])>=100:
            raise ValueError("Schedule limit reached")
        tz = payload["timezone"]
        if not isinstance(tz,str) or len(tz)>100:
            raise ValueError("Invalid time zone")
        try:
            ZoneInfo(tz)
        except Exception:
            raise ValueError("Invalid IANA time zone")
        calendar = payload.get("calendar_id") or None
        if calendar and calendar not in config["calendars"]:
            raise ValueError("Holiday calendar not found")
        when = iso_day(payload["from"])
        if when < today:
            raise ValueError("Schedule changes cannot be backdated")
        if any(s["name"].casefold()==label.casefold() for k,s in config["schedules"].items() if k!=ident):
            raise ValueError("Schedule name already exists")
        revisions = existing["revisions"][:] if existing else []
        if revisions and tz!=revisions[-1]["timezone"]:
            raise ValueError("Create a separate schedule to change timezone")
        if revisions and when.isoformat() < revisions[-1]["from"]:
            raise ValueError("Use a date on or after the latest revision")
        # Replace only a not-yet-effective revision or today's configuration.
        if revisions and revisions[-1]["from"]==when.isoformat():
            revisions.pop()
        if len(revisions)>=200:
            raise ValueError("Schedule revision limit reached")
        revisions.append({"from":when.isoformat(),"timezone":tz,"days":validate_days(payload["days"]),"calendar_id":calendar})
        config["schedules"][ident] = {"name":label,"revisions":revisions}
    elif action == "delete_schedule":
        ident = payload["id"]
        schedule = config["schedules"].get(ident)
        if not schedule or schedule.get("archived"):
            raise ValueError("Schedule not found or already archived")
        usage = schedule_usage(config, ident, today, live_members)
        if usage == "in_use":
            raise ValueError("Reassign employees and remove future assignments before deleting this schedule")
        if usage == "historical":
            schedule["archived"] = True
        else:
            del config["schedules"][ident]
    elif action == "calendar":
        label = name(payload["name"])
        ident = payload.get("id") or new_id()
        existing = config["calendars"].get(ident)
        if payload.get("id") and not existing:
            raise ValueError("Calendar not found")
        if not existing and len(config["calendars"])>=100:
            raise ValueError("Calendar limit reached")
        if any(c["name"].casefold()==label.casefold() for k,c in config["calendars"].items() if k!=ident):
            raise ValueError("Calendar name already exists")
        config["calendars"][ident] = {"name":label,"entries":existing["entries"] if existing else {}}
    elif action == "delete_calendar":
        ident = payload["id"]
        if ident not in config["calendars"]:
            raise ValueError("Holiday calendar not found")
        if calendar_is_referenced(config, ident):
            raise ValueError("This calendar is referenced by a current, future or historical work schedule and cannot be deleted")
        del config["calendars"][ident]
    elif action == "holidays":
        calendar = config["calendars"].get(payload["id"])
        if calendar is None:
            raise ValueError("Calendar not found")
        entries = calendar["entries"].copy()
        rows = payload["entries"]
        if not isinstance(rows,list) or len(rows)>500:
            raise ValueError("Import at most 500 holidays at a time")
        seen = set()
        for row in rows:
            day = iso_day(row["date"])
            key = day.isoformat()
            if key in seen:
                raise ValueError("Duplicate holiday date")
            seen.add(key)
            if day<today:
                raise ValueError("Past holidays are locked")
            if row.get("delete") is True:
                entries.pop(key,None)
                continue
            if row["duration"] not in ("full","am","pm"):
                raise ValueError("Use full, am or pm for duration")
            if key in entries and payload.get("import") is True:
                raise ValueError("Import contains an existing holiday date")
            entries[key] = {"name":name(row["name"]),"duration":row["duration"]}
        if len(entries)>10000:
            raise ValueError("Holiday calendar limit reached")
        calendar["entries"] = entries
    else:
        raise ValueError("Invalid action")


def assign(config, member, payload, today):
    day = iso_day(payload["from"])
    if day<today:
        raise ValueError("Assignments cannot be backdated")
    ident = payload.get("schedule_id") or None
    if ident:
        schedule = config["schedules"].get(ident)
        if schedule and schedule.get("archived"):
            raise ValueError("Archived schedules cannot be assigned")
        revision = effective(schedule["revisions"],day) if schedule else None
        if not revision:
            raise ValueError("Schedule is not effective on that date")
        if revision["timezone"] != (member.timezone_name or "Asia/Colombo").strip():
            raise ValueError("Employee and schedule time zones must match. Update the employee's timezone in Staff first.")
    rows = config["assignments"].get(member.id, [])[:]
    if len(rows)>=200:
        raise ValueError("Assignment limit reached")
    rows = [r for r in rows if r["from"]!=day.isoformat()]
    rows.append({"from":day.isoformat(),"schedule_id":ident})
    config["assignments"][member.id] = sorted(rows,key=lambda r:r["from"])

def assign_many(config, members_with_today, payload):
    """Validate every assignment against a staging copy before changing any."""
    staged = {**config, "assignments": config["assignments"].copy()}
    for member, today in members_with_today:
        assign(staged, member, payload, today)
    config["assignments"] = staged["assignments"]


def calamari_holiday_entries(rows, start, end):
    """Normalise the documented holiday response, clipped to the chosen year.
    Do not silently report an empty calendar for malformed provider data."""
    if not isinstance(rows, list):
        raise ValueError("Invalid holiday response")
    entries = set()
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("Invalid holiday response")
        first, last = iso_day(row.get("start")), iso_day(row.get("end"))
        title = row.get("name")
        half = row.get("halfDay")
        period = row.get("halfdayPeriod")
        if first > last or not isinstance(title, str) or not title.strip() or type(half) is not bool or (half and period not in ("AM", "PM")):
            raise ValueError("Invalid holiday response")
        cursor = max(start, first)
        while cursor <= min(end, last):
            entries.add((cursor.isoformat(), title.strip()[:250], period.lower() if half else "full"))
            cursor += timedelta(days=1)
    return [{"date": d, "name": n, "duration": duration} for d,n,duration in sorted(entries)]
