"""Associate selected speed changes with a measured stop, without assigning a cause."""

NEAR_ZERO_KMH = 1.0
MIN_STOP_S = 8
MAX_GAP_S = 1.25


def _continuous(gps, left, right):
    return all(0 < gps[k+1][0] - gps[k][0] <= MAX_GAP_S for k in range(left, right))


def _approach(gps, start, slowdowns):
    # Walk back only through the final slowdown. An earlier stop, a rise of
    # more than 3 km/h or an unobserved interval ends this approach.
    first = start
    high = gps[start][1]
    while first:
        t, v = gps[first-1]
        if (gps[start][0] - t > 18 or v <= NEAR_ZERO_KMH or high-v > 3
                or not _continuous(gps, first-1, first)):
            break
        high = max(high, v)
        first -= 1

    # Use the same three-interval window as the daily slowdown picker.
    # A real decrease is required even if there is an event label nearby.
    windows = []
    for k in range(first, start-2):
        drop = gps[k][1] - gps[k+3][1]
        if drop >= 6:
            windows.append((drop, k))
    if not windows or high < 10:
        return None, False
    _, k = max(windows)
    midpoint = (gps[k][0] + gps[k+3][0])/2
    matches = [peak for peak in slowdowns if any(
        gps[j][0] <= peak <= gps[j+3][0] for _, j in windows)]
    if matches:
        return min(matches, key=lambda t: abs(t-midpoint)), True
    # Seek to an observed downward step, even if the window began on a plateau.
    fall = next(j for j in range(k+1, k+4) if gps[j][1] < gps[j-1][1])
    return gps[min(fall, start-1)][0], False


def pair_stops(events, gps) -> dict[float, dict]:
    """Return linked review anchors by selected event peak, in video seconds.

    Start and end are observed near-zero samples, not interpolated crossings.
    The pair is also keyed by approach only when that slowdown was selected.
    No entries are added for stops with missing evidence on either side.
    """
    departures = sorted(e['peak'] for e in events if e['title'] == '低速提速')
    slowdowns = sorted(e['peak'] for e in events if e['title'] == '明显减速')
    pairs = {}
    for i, (start, v) in enumerate(gps):
        if v > NEAR_ZERO_KMH or (i and gps[i-1][1] <= NEAR_ZERO_KMH):
            continue
        j = i
        while j+1 < len(gps) and gps[j+1][1] <= NEAR_ZERO_KMH:
            j += 1
        end = gps[j][0]
        if end-start < MIN_STOP_S or not _continuous(gps, i, j):
            continue
        # A six-second acceleration window must be close to departure.
        # Never step over another stop to reach an event further downstream.
        peak = next((p for p in departures if end < p <= end+7), None)
        if peak is None:
            continue
        k = j+1
        while k < len(gps) and gps[k][0] < peak-0.0001:
            k += 1
        if (k == len(gps) or not _continuous(gps, j, k)
                or any(gps[n][1] <= NEAR_ZERO_KMH for n in range(j+1, k+1))
                or gps[k][1] < 5):
            continue
        approach, selected = _approach(gps, i, slowdowns)
        if approach is None:
            continue
        pair = dict(start=start, end=end, approach=approach, departure=peak)
        pairs[peak] = pair
        if selected:
            pairs[approach] = pair
    return pairs
