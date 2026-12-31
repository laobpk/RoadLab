// Local east (+X), up (+Y), south (+Z). See RaceTrack.md for data and units.
import {roadFrame} from '../drive_express.js';
import {line, sections, stride} from './nordschleife.js';
import {heights} from './elevation.js';

export const LENGTH = 20832;
export const SECTIONS = sections.map(([s, name]) => ({s, name}));
if (line.length * stride !== LENGTH || line.length !== heights.length) {
  throw new Error('Nordschleife centreline and elevation tables must cover the same full lap.');
}

// Expand the compact survey knots to a periodic one-metre roadFrame table.
// Include both neighbours across T13, including when deriving slope and yaw.
function buildPath() {
  const n = line.length, path = [];
  const {atan2, sin, cos} = Math;
  function cubic(a, b, c, d, t) {
    return b + .5*t*((c-a) + t*((2*a-5*b+4*c-d) + t*(3*(b-c)+d-a)));
  }
  let section = 0;
  for (let b = 0; b < n; b++) {
    const a = (b+n-1)%n, c = (b+1)%n, d = (b+2)%n;
    for (let j = 0; j < stride; j++) {
      const t = j/stride, s = path.length;
      if (SECTIONS[section+1]?.s <= s) section++;
      path.push({
        x: cubic(line[a][0], line[b][0], line[c][0], line[d][0], t)/1000,
        z: cubic(line[a][1], line[b][1], line[c][1], line[d][1], t)/1000,
        y: cubic(heights[a], heights[b], heights[c], heights[d], t)/1000,
        width: (line[b][2]*(1-t) + line[c][2]*t)/100,
        name: SECTIONS[section].name, yaw: 0, grade: 0, k: 0
      });
    }
  }
  for (let i = 0; i < LENGTH; i++) {
    const p = path[(i+LENGTH-1)%LENGTH], q = path[(i+1)%LENGTH];
    path[i].yaw = atan2(q.x-p.x, p.z-q.z);
    path[i].grade = (q.y-p.y)/2;
  }
  for (let i = 0; i < LENGTH; i++) {
    const delta = path[(i+2)%LENGTH].yaw - path[(i+LENGTH-2)%LENGTH].yaw;
    path[i].k = atan2(sin(delta), cos(delta))/4;
  }
  path.push(path[0]);
  return path;
}

const path = buildPath();

// Match the two-metre strips used by the circuit mesh. These are procedural
// kerbs, not surveyed elevations. Wrap the final strip across the timing line.
export const kerb = Object.freeze({inner: -.06, outer: .62, height: .062});
const strips = new Uint8Array(LENGTH/2);
for (let i=0; i<strips.length; i++) {
  const s = i*2;
  strips[i] = s<132 || s>LENGTH-16 || Math.abs(path[s].k)>.0022 || Math.abs(path[s+2].k)>.0022;
}
const stripAt = s => Math.floor((s - LENGTH * Math.floor(s / LENGTH)) / 2) % strips.length;
export const raisedKerb = s => Boolean(strips[stripAt(s)]);

// Approximate the tyre rolling over the abrupt back edge and strip ends
// with a short transition. Use the full height on the painted ramp.
export function kerbHeight(s, r) {
  const i = stripAt(s);
  if (!strips[i]) return 0;
  const t = s - 2 * Math.floor(s/2);
  const half = path[i*2].width * (.5 - .25*t) + path[i*2+2].width * .25*t;
  const edge = Math.abs(r) - half;
  if (edge <= kerb.inner || edge >= kerb.outer + .24) return 0;
  const lateral = Math.min((edge-kerb.inner)/(kerb.outer-kerb.inner), (kerb.outer+.24-edge)/.24);
  const start = strips[(i+strips.length-1)%strips.length] ? 1 : Math.min(1, t/.5);
  const end = strips[(i+1)%strips.length] ? 1 : Math.min(1, (2-t)/.5);
  return kerb.height * lateral * start * end;
}

// The race integrator resets x,z to the car's current station each frame.
// Resolve the four wheel centres in this frame, allowing for heading error
// and the local bend, instead of assuming they straddle the centreline.
function wheelSurface(c, forward, right, grip) {
  const sin = Math.sin(c.yaw), cos = Math.cos(c.yaw);
  const dx = -c.z + forward*cos - right*sin;
  const r = c.roadR + c.x + right*cos + forward*sin;
  if (Math.abs(r) < 3.2) return grip ? 1 : 0;
  const k = path[Math.floor(c.roadS % LENGTH + LENGTH) % LENGTH].k;
  const ds = dx / (1 - k*r);
  const s = c.roadS + ds, lateral = r - .5*k*dx*ds;
  if (!grip) return kerbHeight(s, lateral);
  // The mesh has a narrow paved strip outside the white line. Fade
  // over one tyre width when a single wheel starts touching grass.
  const edge = path[stripAt(s)*2].width/2 + kerb.outer;
  const verge = Math.min(1, Math.max(0, .5 + (Math.abs(lateral) - edge)/.245));
  return 1 + verge * (Math.min(1, .62/c.friction) - 1);
}
export const trackSurface = {
  contactHeight(c, forward, right) {
    return wheelSurface(c, forward, right, false);
  },
  contactGrip(c, forward, right) {
    return wheelSurface(c, forward, right, true);
  }
};

// s: continuous lap distance (m), r: lateral metres to the driver's right.
// Keep drive_express yaw/k (positive right) and race heading/curvature
// (positive left) explicit to avoid reflecting the circuit in the renderer.
export function sample(s, r = 0) {
  s -= LENGTH * Math.floor(s / LENGTH);
  if (s === LENGTH) s = 0; // Tiny negative distances can round to a full lap.
  const p = roadFrame(path, LENGTH, s, r);
  const i = Math.floor(s), t = s-i;
  p.heading = Math.atan2(Math.sin(p.yaw), -Math.cos(p.yaw));
  p.curvature = -p.k;
  p.width = path[i].width*(1-t) + path[i+1].width*t;
  p.name = path[i].name;
  return p;
}
