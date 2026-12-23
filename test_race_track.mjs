// Offline regression for the measured route and the shared road frame.
import assert from 'node:assert/strict';
import {LENGTH, SECTIONS, sample} from './web/race/track.js';
import {origin} from './web/race/nordschleife.js';

assert.equal(LENGTH, 20832);
assert.equal(SECTIONS.length, 42);
assert.equal(SECTIONS[0].s, 0);
assert.equal(sample(0).name, 'T13');
assert.ok(Math.hypot(sample(0).x, sample(0).z) < 4);
assert.equal(origin.lat, 50.3378295);
assert.equal(origin.lon, 6.9507701);
assert.ok(Math.abs(origin.scale - 1) < .005);
for (const [i, section] of SECTIONS.entries()) {
  assert.ok(section.s < LENGTH);
  assert.equal(sample(section.s).name, section.name);
  assert.equal(sample(section.s - .25).name, SECTIONS.at(i - 1).name);
  if (i > 0) assert.ok(section.s > SECTIONS[i - 1].s);
}
for (const s of [0, .5, 250, 8037.75, 12060, LENGTH - .25]) {
  assert.deepEqual(sample(s), sample(s - LENGTH));
  assert.deepEqual(sample(s), sample(s + LENGTH*3));
}
assert.deepEqual(sample(-Number.EPSILON), sample(0));

const wrap = x => Math.atan2(Math.sin(x), Math.cos(x));
let distance = 0, turn = 0, rise = 0, low = Infinity, high = -Infinity;
for (let s = 0; s < LENGTH; s++) {
  const a = sample(s), b = sample(s+1), right = sample(s, 1.5);
  const dx = b.x-a.x, dz = b.z-a.z, ds = Math.hypot(dx, dz);
  assert.ok(Math.abs(ds-1) < .005, 'stationing jump at ' + s);
  assert.ok(Math.abs(wrap(Math.atan2(dx, dz)-a.heading)) < .03);
  assert.ok(Math.abs(wrap(b.heading-a.heading)-a.curvature) < .007);
  assert.ok(Math.abs(a.curvature) < .055);
  assert.ok(Math.abs(b.y-a.y-a.grade) < .003);
  assert.ok(Math.abs(a.grade) < .17, 'spurious depression at ' + s);
  assert.ok(a.width >= 7 && a.width <= 12 && Math.abs(b.width-a.width) < .12);
  assert.ok(Math.abs(right.x-a.x + 1.5*Math.cos(a.heading)) < 1e-9);
  assert.ok(Math.abs(right.z-a.z - 1.5*Math.sin(a.heading)) < 1e-9);
  assert.equal(right.y, a.y);
  distance += ds;
  turn += wrap(b.heading-a.heading);
  rise += Math.max(0, b.y-a.y);
  low = Math.min(low, a.y);
  high = Math.max(high, a.y);
}
assert.ok(Math.abs(distance-LENGTH) < .1);
assert.ok(Math.abs(turn + Math.PI*2) < 1e-8); // Clockwise, no reversed sections.
assert.ok(low > 334 && low < 336 && high > 626 && high < 628);
assert.ok(rise > 519 && rise < 523);

// Local landmarks distinguish the long loop from a mirrored/GP/tourist layout.
assert.ok(sample(250).curvature > .035); // Sabine-Schmitz-Kurve, left.
assert.ok(sample(3900).x < -2100 && sample(3900).curvature < -.01); // Aremberg, right.
assert.ok(sample(8037).z < -4300 && sample(8037).y > 337); // Breidscheid bridge deck.
assert.ok(sample(8200).grade > .12);
assert.ok(sample(12100).name === 'Karussell' && sample(12100).curvature > .02);
assert.ok(sample(14360).x > 3800 && sample(14360).name === 'Brünnchen');
for (let s = 18000; s < 19100; s += 10) {
  assert.equal(sample(s).name, 'Döttinger Höhe');
  assert.ok(Math.abs(sample(s).curvature) < .0002);
}
console.log(`Nordschleife ${distance.toFixed(2)} m, ${SECTIONS.length} sections, ` +
  `${low.toFixed(1)}–${high.toFixed(1)} m, ascent ${rise.toFixed(1)} m`);
