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
