"""Shared, read-only planning arithmetic. All intervals are local minutes.
No event titles, credentials, employee identifiers, or task contents are used.
"""
import math

OFFICE = [(540, 735), (795, 1080)]  # 09:00–18:00, 12:15–13:15 lunch
STANDARD_MINUTES = 480


def merge_ranges(ranges):
    merged = []
    for start, end in sorted(ranges):
        if end <= start:
            continue
        if merged and start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(end, merged[-1][1]))
        else:
            merged.append((start, end))
    return merged


def intersection_minutes(left, right):
    return sum(max(0, min(b, d) - max(a, c))
               for a, b in merge_ranges(left)
               for c, d in merge_ranges(right))


def subtract_ranges(windows, blocked):
    remaining = []
    for start, end in merge_ranges(windows):
        cursor = start
        for a, b in merge_ranges(blocked):
            if b <= cursor or a >= end:
                continue
            if a > cursor:
                remaining.append((cursor, a))
            cursor = max(cursor, b)
            if cursor >= end:
                break
        if cursor < end:
            remaining.append((cursor, end))
    return remaining


def day_capacity(windows, busy, elapsed_until, planned_minutes, unestimated=0, *,
                 recorded_seconds=0, recorded_ranges=(), net_minutes=None, slots_verified=True):
    """Workload capacity is a daily quota, independent of time of day.

    Calendar commitments already covered by recorded work are not charged
    twice. Slot availability is a separate, conservative scheduling limit.
    When a leave duration is known but its location is not, use the reduced
    quota and conservatively charge possible busy time; never claim slots.
    """
    full = sum(b-a for a,b in merge_ranges(windows))
    net = max(0, math.floor(full if net_minutes is None else net_minutes))
    remaining = [(max(a, elapsed_until), b) for a,b in windows if b > elapsed_until]
    remaining_minutes = sum(b-a for a,b in merge_ranges(remaining))
    calendar_minutes = intersection_minutes(windows, busy)
    unrecorded_calendar = intersection_minutes(windows, subtract_ranges(busy, recorded_ranges))
    future_busy = intersection_minutes(remaining, busy)
    recorded = max(0, math.floor(recorded_seconds/60))
    untracked_busy = min(net, max(0, math.ceil(unrecorded_calendar)))
    planned = max(0, math.ceil(planned_minutes))
    balance = net - recorded - untracked_busy - planned
    available = max(0, balance)
    slot_minutes = max(0, math.floor(remaining_minutes-future_busy)) if slots_verified else None
    return {
        "work_minutes": net,
        "recorded_seconds": recorded_seconds,
        "recorded_minutes": recorded,
        "elapsed_minutes": math.ceil(full-remaining_minutes) if slots_verified else None,
        "busy_minutes": math.ceil(calendar_minutes),
        "untracked_busy_minutes": untracked_busy,
        "remaining_busy_minutes": math.ceil(future_busy) if slots_verified else None,
        "remaining_planned_minutes": planned,
        "available_minutes": available,
        "overplanned_minutes": max(0, -balance),
        "unestimated_tasks": unestimated,
        "remaining_slot_minutes": slot_minutes,
        "schedulable_minutes": min(available,max(0,slot_minutes-planned)) if slot_minutes is not None else None,
        "calendar_free_windows": [[math.ceil(a), math.floor(b)] for a,b in subtract_ranges(remaining,busy)
                         if math.floor(b)>math.ceil(a)] if slots_verified else None,
    }
