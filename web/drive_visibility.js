// Relative cues for RoadLab's unannotated 640×360 daylight front camera.
// No distances, water depths or calibrated probabilities can be inferred here.
const W = 640, H = 360, stride = 4 * W;
const unit = value => Math.max(0, Math.min(1, value));
const unknown = () => ({ quality: 0, visibility: 0, water: 0, valid: false });

// Bright, thin streaks against distant scenery. Trim both tails so that wires,
// poles and isolated patches of featureless sky don't dominate the frame.
function streakDensity(p) {
  const cells = new Uint16Array(40);
  for (let y = 16; y < 136; y++) {
    const row = Math.floor((y - 16) / 30) * 10;
    for (let x = 20, i = stride * y + 4 * x + 1; x < 620; x++, i += 4) {
      const v = p[i], a = p[i - 2 * stride], b = p[i + 2 * stride];
      if (v - a > 8 && v - b > 8 && Math.abs(a - b) < 6 && v - b < 60 && v < 250) {
        cells[row + Math.floor((x - 20) / 60)]++;
      }
    }
  }
  cells.sort();
  let sum = 0;
  for (let i = 5; i < 35; i++) sum += cells[i];
  return unit(sum / (30 * 18));
}

function distantContrast(p) {
  // Green-channel 5–95% span around the vanishing point. The nearby
  // lane paint stays very bright even when distant detail disappears.
  const values = new Uint8Array(86 * 6);
  let n = 0, clipped = 0;
  for (let y = 173; y < 179; y++) {
    for (let x = 277; x < 363; x++) {
      const i = y * stride + 4 * x;
      if (p[i + 3] < 240 || p[i + 1] < 6 || p[i + 1] >= 251) clipped++;
      values[n++] = p[i + 1];
    }
  }
  if (clipped > n / 2) return null;
  values.sort();
  return unit((values[n - 1 - Math.floor(n * .05)] - values[Math.floor(n * .05)] - 20) / 72);
}

function waterCue(p) {
  // Look for cool highlights bordered by darker asphalt in a road-shaped
  // region. Require spatial support to suppress single glints and markings.
  const hits = new Uint8Array(18 * 20);
  const offsets = [-56, -32, 32, 56];
  let total = 0, bright = 0, edges = 0, cells = 0;
  for (let y = 198; y <= 340; y += 2) {
    const half = Math.floor((y - 173) * 1.36), row = Math.floor(y / 20) * 20;
    for (let x = 320 - half; x <= 320 + half; x += 2) {
      const i = stride * y + x * 4, g = p[i + 1], cool = p[i + 2] - p[i];
      total++;
      if (cool <= 16 || g <= 65 || g >= 165) continue;
      if (cool >= 20 && g > 90 && g < 150) bright++;
      for (let k = 0; k < offsets.length; k++) {
        const j = i + offsets[k];
        if (g - p[j + 1] > 13 && p[j + 1] > 30 && cool - (p[j + 2] - p[j]) > 3) {
          if (++hits[row + Math.floor(x / 32)] === 2) cells++;
          edges++;
          break;
        }
      }
    }
  }
  if (cells < 3) return 0;
  return .46 * unit((bright / total - .045) / .23) +
    .34 * unit((edges / total - .003) / .083) + .20 * unit((cells - 3) / 32);
}

export function visibilityFromPixels(imageData) {
  const p = imageData?.data ?? imageData;
  if (!ArrayBuffer.isView(p) || p.BYTES_PER_ELEMENT !== 1 || p.length !== W * H * 4 ||
      (imageData.data && (imageData.width !== W || imageData.height !== H))) return unknown();
  let sky = 0, road = 0, clipped = 0, texture = 0, noise = 0, count = 0;
  for (let y = 24; y < 144; y += 4) {
    for (let x = 40; x < 600; x += 4) {
      const i = stride * y + 4 * x, j = i + stride * 180;
      sky += p[i + 1];
      road += p[j + 1];
      count++;
      if (p[i + 3] < 240 || p[j + 3] < 240 || p[i + 1] >= 251 || p[j + 1] < 6) clipped++;
      const delta = Math.abs(p[j + 1] - p[j + 17]);
      if (delta >= 4) texture++;
      if (delta > 60) noise++;
    }
  }
  const quality = Math.min(unit((sky / count - 108) / 45), unit(((sky - road) / count - 22) / 46),
    unit((.28 - clipped / count) / .2), unit(texture / count / .09), unit((.25 - noise / count) / .15));
  if (quality < .25) return unknown();
  const contrast = distantContrast(p);
  if (contrast == null) return unknown();
  const streaks = streakDensity(p);
  const visibility = unit(.2 + .8 * contrast - .4 * streaks);
  return { quality, visibility, water: waterCue(p), valid: true, streaks, contrast };
}
