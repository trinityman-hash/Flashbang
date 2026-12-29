// Pure clip logic: no Minecraft imports, so it can be tested with Node.

export function newClip(name, dim, time) {
  return { v: 1, name, dim, time, length: 0, origin: null, palette: [], blocks: [], actors: [], cameras: [] };
}

export function paletteIndex(clip, map, type, states) {
  const key = type + JSON.stringify(states);
  let i = map.get(key);
  if (i === undefined) {
    i = clip.palette.push([type, states]) - 1;
    map.set(key, i);
  }
  return i;
}

const r2 = (n) => Math.round(n * 100) / 100;

// A sample is [tick, x, y, z, pitch, yaw, sneaking]. Unchanged poses are not stored.
export function addSample(actor, tick, pose) {
  const s = [tick, r2(pose.x), r2(pose.y), r2(pose.z), Math.round(pose.pitch), Math.round(pose.yaw), pose.sneak ? 1 : 0];
  const k = actor.k;
  const last = k[k.length - 1];
  if (last && s.every((v, i) => i === 0 || v === last[i])) return false;
  // Close the still period, otherwise playback would glide slowly towards the new pose.
  if (last && tick - last[0] > 1) k.push([tick - 1, ...last.slice(1)]);
  k.push(s);
  return true;
}

// Index of the last item whose time is <= t, or -1.
export function lastAtOrBefore(list, t, timeOf) {
  let lo = 0, hi = list.length - 1, found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (timeOf(list[mid]) <= t) { found = mid; lo = mid + 1; }
    else hi = mid - 1;
  }
  return found;
}

const lerp = (a, b, f) => a + (b - a) * f;
export const lerpAngle = (a, b, f) => a + ((((b - a) % 360) + 540) % 360 - 180) * f;

// Pose of an actor at time t (ticks, may be fractional), or null if it does not exist then.
export function actorPose(actor, t) {
  if (t < actor.start || (actor.end !== null && t >= actor.end)) return null;
  const i = lastAtOrBefore(actor.k, t, (s) => s[0]);
  if (i < 0) return null;
  const a = actor.k[i];
  const b = actor.k[i + 1] ?? a;
  const f = b === a ? 0 : (t - a[0]) / (b[0] - a[0]);
  return {
    x: lerp(a[1], b[1], f), y: lerp(a[2], b[2], f), z: lerp(a[3], b[3], f),
    pitch: lerp(a[4], b[4], f), yaw: lerpAngle(a[5], b[5], f),
    sneak: a[6] === 1,
    moving: Math.hypot(b[1] - a[1], b[3] - a[3]) > 0.02,
  };
}

function catmull(p0, p1, p2, p3, f) {
  return 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f * f * f);
}

// Camera on the smooth path at time t. Cameras are {t,x,y,z,pitch,yaw,fov} sorted by t.
export function cameraAt(cameras, t) {
  if (cameras.length === 0) return null;
  const i = lastAtOrBefore(cameras, t, (c) => c.t);
  if (i < 0) return { ...cameras[0] };
  if (i >= cameras.length - 1) return { ...cameras[cameras.length - 1] };
  const c0 = cameras[i - 1] ?? cameras[i], c1 = cameras[i], c2 = cameras[i + 1], c3 = cameras[i + 2] ?? c2;
  const f = (t - c1.t) / (c2.t - c1.t);
  return {
    t,
    x: catmull(c0.x, c1.x, c2.x, c3.x, f),
    y: catmull(c0.y, c1.y, c2.y, c3.y, f),
    z: catmull(c0.z, c1.z, c2.z, c3.z, f),
    pitch: lerp(c1.pitch, c2.pitch, f),
    yaw: lerpAngle(c1.yaw, c2.yaw, f),
    fov: lerp(c1.fov, c2.fov, f),
  };
}

// One camera per tick value: placing again at the same moment replaces it.
export function putCamera(clip, camera) {
  clip.cameras = clip.cameras.filter((c) => c.t !== camera.t);
  clip.cameras.push(camera);
  clip.cameras.sort((a, b) => a.t - b.t);
}

export function splitText(text, size) {
  const parts = [];
  for (let i = 0; i < text.length; i += size) parts.push(text.slice(i, i + size));
  return parts;
}
