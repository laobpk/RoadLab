"""Track fixed sections across dates independently of Daily's highlight selection."""
from bisect import bisect_left
from functools import cache
import json
import math
import re

import flow_route
from recorder_paths import ROOT, SESSIONS
from traffic_flow import covered

CONFIG = ROOT / "private" / "flow-anchors.json"
TRIP_ID = re.compile(r"[0-9]{8}_[0-9]{6}")
CROSSING_SPEED = 2  # m/s at the two boundaries only; a full stop inside is allowed.


def _continuous(trip, start, end):
    """When present, check the regular video stream without using hits or speed."""
    if end > trip.get("duration", math.inf):
        return False
    times = trip.get("_times")
    return times is None or covered(times, start, end,
                                    bisect_left(times, start), bisect_left(times, end))


def collect(trips, configs=None) -> list[dict]:
    """Return matching PTS windows and explicitly list all unmatched cross-day trips."""
    if configs is None:
        try:
            configs = json.loads(CONFIG.read_text(encoding="utf-8-sig"))
        except (OSError, ValueError):
            return []
    if not isinstance(configs, (list, tuple)):
        return []
    by_id = {t["id"]: t for t in trips if isinstance(t.get("id"), str)
             and TRIP_ID.fullmatch(t["id"])}

    @cache
    def trace(name):
        return flow_route.load(SESSIONS / name)

    anchors = []
    for config in configs:
        if not isinstance(config, dict):
            continue
        label, name = config.get("label"), config.get("id")
        start, end = config.get("start"), config.get("end")
        if not (isinstance(label, str) and label.strip() and isinstance(name, str)
                and name in by_id and type(start) in (int, float) and type(end) in (int, float)
                and 0 <= start < end < math.inf and _continuous(by_id[name], start, end)):
            continue
        origin = trace(name)
        if not flow_route.source_path(origin, start, end, min_crossing_speed=CROSSING_SPEED):
            continue
        matches, unmatched = [], []
        for other, trip in by_id.items():
            if name[:8] == other[:8]:
                continue
            result = flow_route.match(origin, start, end, trace(other),
                                      min_crossing_speed=CROSSING_SPEED)
            if result and _continuous(trip, result["start"], result["end"]):
                matches.append(dict(id=other, **result))
            else:
                unmatched.append(other)
        anchors.append(dict(label=label, id=name, start=start, end=end,
                            matches=matches, unmatched=unmatched))
    return anchors
