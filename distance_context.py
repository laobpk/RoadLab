"""Conservative projected vehicle positions for the fixed 640 x 360 Z Flip5 view.

Only the current detector row is used. 'far' requires a separately visible
lead in the same estimated lane. These labels cannot establish range, intent,
or whether vehicles follow the same lane through a bend or junction.
"""
from follow_replay import lane_pair
from interaction import cx, front, lane_range, rank, width


def _supported(pair):
    """Avoid extending implausible near markings into the distant image."""
    if not pair:
        return False
    (left, ml), (right, mr) = pair
    horizon = 212 - (right-left)/(mr-ml)
    return (115 <= right-left <= 195 and 157 <= horizon <= 180
            and abs(ml+mr) <= 1.05 and abs(left+ml*(horizon-212)-300) <= 36
            and abs((left+right+(ml+mr)*22)/2-300) <= 35)


def _slot(box, pair):
    x,y,r,b,p = box
    if not (p>=.5 and x>0 and y>0 and r<639 and r-x>=12 and b-y>=9 and 175<=b<=270):
        return None
    bounds = lane_range(pair,b)
    if not bounds:
        return None
    l,h = bounds
    span = h-l
    size = width(box)/span
    if not .24<=size<=.88:
        return None
    # Lateral displacement and half box width, both in lane widths.
    offset = (cx(box)-(l+h)/2)/span
    return offset,size/2


def _obscured(i, boxes):
    """Overlap as a fraction of the smaller, distant car, not union area."""
    x,y,r,b,_ = boxes[i]
    for j,(u,v,w,z,p) in enumerate(boxes):
        if j==i or p<.38:
            continue
        area = max(0,min(r,w)-max(x,u))*max(0,min(b,z)-max(y,v))
        if area > .30*(r-x)*(b-y):
            return True
    return False


def classify(row) -> list[str]:
    """One of 'lead', 'far', 'side', 'unknown' per box, in detector order."""
    _,boxes,lines = row
    roles = ['unknown']*len(boxes)
    if not boxes:
        return roles
    pair = lane_pair(lines)
    if not _supported(pair):
        return roles
    slots = [_slot(box,pair) for box in boxes]
    for i,slot in enumerate(slots):
        if slot is None:
            continue
        offset,half = slot
        # Keep the complete near edge outside the ego lane. There is no
        # calibrated projection of the lane beyond the adjacent one.
        if .70<=abs(offset)<=1.30 and abs(offset)-half>=.5 and abs(offset)+half<=1.58:
            roles[i] = 'side'

    # Choose before applying the tighter geometry filters. A rejected nearer
    # box must not promote a more distant one to the lead.
    lead = front(boxes,None,pair)
    if not lead:
        return roles
    idx = next((i for i,b in enumerate(boxes) if b[:4]==lead and b[4]>=.50),None)
    if idx is None:
        return roles
    slot = slots[idx]
    if not slot or abs(slot[0])>.28 or abs(slot[0])+slot[1]>.55:
        return roles
    roles[idx] = 'lead'
    distant = []
    for i,(box,slot) in enumerate(zip(boxes,slots)):
        if (slot and box[4]>=.55 and abs(slot[0])<=.22 and abs(slot[0])+slot[1]<=.5
                and rank(box,lead)=='beyond' and width(box)<=.70*width(lead)
                and not _obscured(i,boxes)):
            distant.append(i)
    if len(distant)==1:
        roles[distant[0]] = 'far'
    return roles
