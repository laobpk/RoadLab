"""Causal, camera-only follow-up of a single right-neighbour encounter.

An active episode means a reason for caution has not been resolved. It is
not a throttle command. Positions and derivatives are in 640 x 360 pixels.
"""
from copy import deepcopy
from math import floor
from statistics import median

from interaction import (corridor, cx, front, history, lane_range, predict,
                         rank, right_boundary, trend, width)
from interaction_check import group_follow
from shadow_policy import decide

ENTER, HANDOVER, CONFIRM = .20, .40, .80
LABELS = dict(watch='保持观察', coast='收油观察', brake='制动候选',
              ease='减弱收油', verify='确认稳定', follow='恢复跟车', unknown='证据不足')


def motion(track):
    """Two independent image cues. A miss breaks the accumulation of evidence."""
    if len(track) < 12 or track[-1][0]-track[0][0] < .9:
        return None
    w = width(track[-1][1])
    growth = trend(track, width)
    drop = trend(track, lambda b: b[3])
    if growth is None or drop is None:
        return None
    growth = 100*growth/w
    # A recent reversal should veto release before the slower slope catches up.
    t, box = track[-1]
    prior = [b for s,b in track if .2 <= t-s <= .48]
    if not prior:
        return None
    jump = (w-median(map(width,prior)) > max(2, .045*w)
            or box[3]-median(b[3] for b in prior) > 2)
    return dict(growth=round(growth,2), drop=round(drop,2),
                quiet=growth <= 4 and drop <= 1.5 and not jump,
                steady=growth <= 7 and drop <= 2 and not jump,
                closing=growth >= 10 and drop >= 2,
                opening=growth <= -8 and drop <= -1.5 and not jump)


def lane_pair(lines):
    right = right_boundary(lines)
    if right:
        left = right_boundary([[y, *(600-x for x in reversed(xs))] for y,*xs in lines])
        if left:
            return [[600-left[0], -left[1]], right[:2]]


def fresh_marks(rows):
    """A historical median alone cannot maintain a lane through a blind interval."""
    for t,_,lines in reversed(rows):
        if rows[-1][0]-t > .14:
            break
        if lane_pair(lines):
            return True
    return False


def centered(box, lines, margin=.2):
    span = lane_range(lines, box[3]) if box else None
    if not span:
        return False
    l,r = span
    return abs(cx(box)-(l+r)/2) <= margin*(r-l) and l <= box[0] and box[2] <= r


class Memory:
    def __init__(self):
        self.active = False
        self.resumed = None
        self.starts = {}
        self.last = None
        self.last_marks = None
        self.was_between = False
        self.confirmed = False
        self.tracks = {'lead': [], 'target': []}
        self.positions = []
        self.easing = False

    def dwell(self, name, t, present):
        if not present:
            self.starts.pop(name, None)
            return 0.
        return round(t-self.starts.setdefault(name, t), 5)

    def step(self, past, match):
        t, boxes, _ = past[-1]
        side, lead = match['target'], match['lead']
        if self.last is not None and t-self.last > .14:
            self.starts.clear()
            self.positions.clear()
            self.easing = False
            self.resumed = None
            self.was_between = False
            self.confirmed = False
        for key, tr in self.tracks.items():
            box = match[key]
            if self.last is None and box:
                tr.extend(history(past, box)[:-1])
            if not box or (tr and t-tr[-1][0] > .14):
                tr.clear()
            if box:
                tr.append((t,box))
                while t-tr[0][0] > 1.3:
                    tr.pop(0)
        self.last = t
        a,b = motion(self.tracks['target']),motion(self.tracks['lead'])
        # Re-evaluate v1 without handing it a different right car. Its nearest
        # *other* detection may change, so never use that alone for a handover.
        p = predict(past,t,[t,*side]) if side else None
        raw = decide(p) if p else dict(action='unknown', source=None)
        lines = p['lines'] if p else corridor(past)
        both = bool(lines and lines[0] and fresh_marks(past))
        nearest = front(boxes,None,lines)
        paired = bool(p and lead and p['lead']==lead)
        order = p['order'] if paired else 'unknown'
        if self.last_marks is not None and t-self.last_marks > .65:
            self.was_between = False
        if both:
            self.last_marks = t
        if order != 'unknown' and both:
            self.was_between = order == 'between'
        span = lane_range(lines,side[3]) if side else None
        pos = None
        if both and span:
            pos = (cx(side)-span[0])/(span[1]-span[0])
            self.positions.append((t,pos))
            while t-self.positions[0][0] > 1.05:
                self.positions.pop(0)
        else:
            self.positions.clear()
        lateral = trend(self.positions,lambda x:x) if len(self.positions) >= 10 else None
        stable = lateral is not None and abs(lateral) <= .07
        # Admit a nearer, fully observed replacement even if it now occludes
        # the old lead. Never transfer to an anonymous third detection.
        candidate = (both and side is not None and nearest == side
                     and centered(side,lines,.26) and self.was_between
                     and (not lead or rank(side,lead) != 'beyond'))
        transfer = self.dwell('transfer',t,candidate)
        role = ('target' if transfer >= HANDOVER else
                'lead' if lead and nearest == lead else None)
        primary = a if role == 'target' else b if role == 'lead' else None
        growing = bool(primary and primary['closing'] and side)
        brake = paired and raw['action']=='brake' and role=='lead'
        # The old two-car rule can still say "side" long after that car has
        # become the lead. Once established, use its longitudinal motion.
        risk = (growing or (role != 'target' and paired and raw['action']=='coast'
                            and (raw['source']=='side' or role=='lead')))
        if self.dwell('risk',t,risk or brake) >= ENTER or brake:
            self.active = True
            self.resumed = None
        # A shrinking box can indicate increasing separation even during
        # lateral motion. Soften the hypothesis, without ending the episode.
        opening = (self.active and paired and both and role=='lead' and order=='between'
                   and a and a['opening'] and b and b['quiet'] and not brake
                   and side[3] <= 205 and width(side) <= 75)
        if self.dwell('opening',t,opening) >= .33:
            self.easing = True
        # An occluded old lead need not cancel the easing signal if the
        # tracked side car itself now occupies the nearest visible slot.
        if not (self.active and both and a and a['steady'] and not brake and
                ((paired and order=='between' and b and b['quiet']) or candidate
                 or (nearest==side and self.was_between and (not lead or b and b['quiet'])))):
            self.easing = False

        # Release requires persistent *positive* evidence for the same car.
        # In particular an absent target or an expired timeout cannot qualify.
        withdrawn = bool(paired and raw.get('gap') is not None and raw['gap'] >= .85
                         and raw.get('gapRate') is not None and raw['gapRate'] >= 0)
        settled = (role=='target' and centered(side,lines) and stable)
        behind = (role=='lead' and paired and centered(lead,lines)
                  and (order=='beyond' or withdrawn))
        # After confirmation tolerate small perspective jitter. Any break in
        # identity or motion evidence still resets the full confirmation.
        continuing = self.confirmed and self.resumed == role and role is not None
        checking = self.active or (role is not None and self.resumed==role)
        ready = bool(checking and both
                     and (settled or behind) and not risk and not brake
                     and primary and primary['steady' if continuing else 'quiet'] and side and a
                     and (role=='target' or not a['closing']))
        proof = max(self.dwell(k,t,ready and role==k) for k in ('lead','target'))
        self.confirmed = proof >= CONFIRM
        released = self.active and self.confirmed
        if released:
            self.active = False
            self.resumed = role

        if brake:
            state,why = 'brake','原前车的扩框与下移同时很强，保留制动复核'
        elif growing and self.active:
            state,why = 'coast','当前跟随目标持续变大、底边下移，仍有接近迹象'
        elif not side:
            state,why = 'unknown',match.get('targetReason') or '右车跟踪中断，无法确认相对位置'
        elif not lines:
            state,why = 'unknown','车道边界中断，暂停判断'
        elif self.active and not both:
            state,why = 'unknown','双侧车道线支持不足，不能确认恢复'
        elif self.active and not role and not candidate and not paired:
            state,why = 'unknown','跟随目标尚不明确，继续保留观察'
        elif ready and proof < CONFIRM:
            state,why = 'verify','跟随对象已明确，正在连续核对横移与接近趋势'
        elif self.active and self.easing:
            state,why = 'ease','此前右车框变小且底边上移，当前未见持续逼近，仍留意横移'
        elif self.active:
            if role=='target':
                why = ('跟随对象已变，横向位置仍在变化' if not stable or not centered(side,lines)
                       else '新前车的相对运动还不够稳定')
            elif candidate:
                why = '右车已进入车道内，正在核对跟随对象'
            elif role=='lead' and not centered(lead,lines):
                why = '原前车偏离车道中心，跟随关系仍在变化'
            else:
                why = '持续观察并线影响，尚未确认可以解除'
            state = 'coast'
        elif self.resumed and ready:
            state = 'follow'
            why = ('右车已稳定成为新前车' if role=='target' else '原前车仍在前方，右车影响减弱')+'，回到常规跟车'
        elif self.resumed:
            state,why = 'unknown','恢复后观测条件改变，重新核对跟随关系'
        elif raw['action']=='unknown' or not paired:
            state,why = 'unknown','两车的相对位置尚不明确'
        else:
            state,why = 'watch',('正在确认接近趋势' if risk else raw['reason'])
        return dict(time=t, state=state, reason=why, active=self.active, role=role,
                    target=side, lead=lead, lines=lines, both=both, order=order,
                    sideMotion=a, leadMotion=b, raw=raw['action'], released=released,
                    lateral=round(lateral,3) if lateral is not None else None,
                    position=round(pos,3) if pos is not None else None,
                    # Do not round e.g. 0.7998 up to a completed 0.80 s in the UI.
                    proof=floor(min(proof,CONFIRM)*100)/100)


def continuous(old, new):
    w, h = width(old), old[3]-old[1]
    return (new is not None and abs(cx(new)-cx(old)) <= max(2, .06*w)
            and abs(new[3]-old[3]) <= 1.5 and abs(width(new)-w) <= max(1.5, .05*w)
            and abs(new[3]-new[1]-h) <= max(2, .07*h))


def same_slot(past, old, new):
    """Require positive lane and identity evidence across one 15 Hz miss."""
    if not continuous(old,new) or len(past)<3 or past[-1][0]-past[-3][0] > .14:
        return False
    w, h = width(old), old[3]-old[1]
    # Compare the raw markings at the same image height. A smoothed lane
    # alone might conceal a sudden change during the miss.
    first = None
    for row, expected in zip(past[-3:], (old, None, new)):
        lines = lane_pair(row[2])
        span = lane_range(lines, old[3])
        if not span or not centered(expected or old,lines):
            return False
        first = first or span
        if max(abs(a-b) for a,b in zip(first,span)) > .10*(first[1]-first[0]):
            return False
        # Even a low-confidence competing detection or a foreground box
        # near the last observed slot is a reason to discard the history.
        for b in row[1]:
            if b[:4] == expected:
                if b[4] < .65:
                    return False
                continue
            if (b[3] >= old[3] and centered(b,lines,.35)
                    or abs(cx(b)-cx(old)) < .35*w and abs(b[3]-old[3]) < .25*h
                    or b[3] >= old[3]-2 and b[1] < old[3]
                    and min(b[2],old[2])-max(b[0],old[0]) > .25*w):
                return False
    return True


class ShortMemory:
    """Try a discounted confirmation alongside a full reset, never fill a box."""
    def __init__(self):
        self.strict = Memory()
        self.last = None
        self.pending = None
        self.trial = None

    def step(self, past, match):
        t, boxes, _ = past[-1]
        prev, pending = self.last, self.pending
        self.pending = None
        # Limit the experiment to an established replacement front car.
        # The unmodified rule still processes the miss and every later frame.
        if (not self.trial and prev and prev['active']
                and prev['state']=='verify' and prev['role']=='target'
                and prev['proof'] >= CONFIRM/2 and not prev['lead'] and not match['lead']
                and match.get('targetReason')=='本帧未匹配' and t-prev['time'] <= .14):
            self.pending = deepcopy(self.strict)
        self.last = strict = self.strict.step(past,match)
        if self.pending and (not strict['both'] or front(boxes,None,strict['lines'])):
            self.pending = None
        if pending and not match['lead'] and same_slot(
                past, pending.tracks['target'][-1][1], match['target']):
            # Only pre-miss observed time earns credit. The gap earns none.
            credit = min(CONFIRM, pending.last-pending.starts['target'])/2
            pending.starts['target'] = t-credit
            self.trial = pending
        if self.trial and continuous(self.trial.tracks['target'][-1][1],match['target']):
            trial = self.trial.step(past,match)
            if trial['role']=='target' and (trial['state']=='verify' or trial['released']):
                if pending:
                    trial['reused'] = True
                if trial['released']:
                    self.strict, self.trial = self.trial, None
                    self.last = trial
                return trial
        if self.trial:
            # A fresh loss of evidence cancels the entire trial. Continue
            # from the independent full reset, including its shorter tracks.
            self.trial = None
            if not pending:
                strict['discarded'] = True
        return strict


def replay(rows,seed,start=None,*,short_memory=False):
    """Walk forward once. The identity tracker never sees decision or GPS data."""
    # A half-second detection may precede the first lamp/approach observation.
    # Resolve that seed onto the actual observation, never backdate a decision.
    if start is None:
        start = seed[0]
    if any(a[0]>=b[0] for a,b in zip(rows,rows[1:])):
        raise ValueError('观测时间须递增')
    initial = predict(rows,start,seed)
    times = [t for t,_,_ in rows if t>start]
    matches = [initial]+group_follow(rows,start,initial['target'],initial['lead'],times)
    memory = ShortMemory() if short_memory else Memory()
    result = []
    first = 0
    for i,row in enumerate(rows):
        t = row[0]
        if t < start:
            continue
        while rows[first][0] < t-2.2:
            first += 1
        result.append(memory.step(rows[first:i+1],matches[len(result)]))
    return result
