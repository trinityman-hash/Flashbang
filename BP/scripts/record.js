import { world, system, EquipmentSlot } from "@minecraft/server";
import { newClip, paletteIndex, addSample } from "./clip.js";
import { blockAt, describe } from "./blocks.js";
import { saveClip, settings } from "./storage.js";

const MAX_TICKS = 20 * 60 * 3; // 3 minutes
const MAX_ENTRIES = 60000;     // keeps the saved clip and phone memory reasonable
const MAX_BLOCKS = 8000;       // a phone has to rewind all of these in one go
const MAX_ACTORS = 60;
export const PUPPET_TAG = "fb_puppet";

let rec = null;
export const isRecording = () => rec !== null;

export function startRecording(player, name) {
  const cfg = settings();
  const clip = newClip(name, player.dimension.id, world.getTimeOfDay());
  const o = player.location;
  clip.origin = { x: Math.floor(o.x), y: Math.floor(o.y), z: Math.floor(o.z) };
  rec = {
    clip, cfg, player, tick: 0, entries: 0,
    palette: new Map(), known: new Map(), dirty: new Set(),
    actors: new Map(), scan: null,
  };
  rec.interval = system.runInterval(step, 1);
}

export function stopRecording(reason) {
  if (!rec) return null;
  system.clearRun(rec.interval);
  flushDirty();
  const { clip, player, tick } = rec;
  clip.length = tick;
  rec = null;
  saveClip(clip);
  if (player.isValid) {
    player.sendMessage(`§a[Flashbang] Saved "${clip.name}": ${(tick / 20).toFixed(1)}s, ${clip.actors.length} actors, ${clip.blocks.length} block changes.${reason ? " " + reason : ""}`);
  }
  return clip;
}

// Call whenever a block may have changed. `before` is its state prior to the change, if known.
export function touch(dim, x, y, z, before) {
  if (!rec || dim.id !== rec.clip.dim) return;
  const key = `${x},${y},${z}`;
  if (before && !rec.known.has(key)) rec.known.set(key, paletteIndex(rec.clip, rec.palette, ...before));
  rec.dirty.add(key);
}

function check(x, y, z) {
  const block = blockAt(rec.player.dimension, x, y, z);
  if (!block) return true;
  if (block.typeId === "minecraft:moving_block") return false; // piston mid-move: look again later
  const key = `${x},${y},${z}`;
  const now = paletteIndex(rec.clip, rec.palette, ...describe(block));
  const old = rec.known.get(key);
  if (old === now) return true;
  rec.known.set(key, now);
  if (old === undefined) return true; // first time seen: this is the baseline
  rec.clip.blocks.push([rec.tick, x, y, z, old, now]);
  rec.entries++;
  return true;
}

function flushDirty() {
  if (!rec.player.isValid || rec.player.dimension.id !== rec.clip.dim) return;
  for (const key of rec.dirty) {
    const [x, y, z] = key.split(",").map(Number);
    if (check(x, y, z)) rec.dirty.delete(key);
  }
}

// Slowly sweeps a box around the player to find changes that no event reports.
function* sweep(center, radius, height) {
  for (let y = center.y - height; y <= center.y + height; y++)
    for (let x = center.x - radius; x <= center.x + radius; x++)
      for (let z = center.z - radius; z <= center.z + radius; z++) yield [x, y, z];
}

function scanSome() {
  const { cfg, player } = rec;
  for (let n = 0; n < cfg.budget; n++) {
    let next = rec.scan?.next();
    if (!next || next.done) {
      const p = player.location;
      rec.scan = sweep({ x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) }, cfg.scanRadius, cfg.scanHeight);
      next = rec.scan.next();
    }
    const [x, y, z] = next.value;
    check(x, y, z);
  }
}

function equipmentOf(entity) {
  const eq = entity.getComponent("minecraft:equippable");
  if (!eq) return undefined;
  const slots = [EquipmentSlot.Mainhand, EquipmentSlot.Offhand, EquipmentSlot.Head, EquipmentSlot.Chest, EquipmentSlot.Legs, EquipmentSlot.Feet];
  return slots.map((s) => eq.getEquipment(s)?.typeId ?? "");
}

function sampleActors() {
  const { player, cfg, clip, tick } = rec;
  const seen = new Set();
  const found = player.dimension.getEntities({ location: player.location, maxDistance: cfg.chunks * 16 });
  for (const e of found) {
    if (!e.isValid || e.typeId === "minecraft:item" || e.typeId === "minecraft:xp_orb" || e.hasTag(PUPPET_TAG)) continue;
    let actor = rec.actors.get(e.id);
    if (!actor) {
      if (clip.actors.length >= MAX_ACTORS) continue;
      const isPlayer = e.typeId === "minecraft:player";
      actor = { type: e.typeId, name: isPlayer ? e.name : e.nameTag, start: tick, end: null, k: [], equip: [], swings: [] };
      rec.actors.set(e.id, actor);
      clip.actors.push(actor);
    }
    seen.add(e.id);
    const l = e.location, r = e.getRotation();
    const before = actor.k.length;
    addSample(actor, tick, { x: l.x, y: l.y, z: l.z, pitch: r.x, yaw: r.y, sneak: e.isSneaking });
    rec.entries += actor.k.length - before;
    if (actor.type === "minecraft:player" && tick % 5 === 0) {
      const items = equipmentOf(e);
      if (items && items.join() !== actor.equip.at(-1)?.[1].join()) actor.equip.push([tick, items]);
    }
  }
  // Anything no longer found has died, despawned or left the recording distance.
  for (const [id, actor] of rec.actors) {
    if (!seen.has(id)) { actor.end = tick; rec.actors.delete(id); }
  }
}

export function recordSwing(entity) {
  rec?.actors.get(entity.id)?.swings.push(rec.tick);
}

function step() {
  const { player } = rec;
  if (!player.isValid) return void stopRecording();
  if (player.dimension.id !== rec.clip.dim) return void stopRecording("Stopped because you changed dimension.");
  try {
    flushDirty();
    sampleActors();
    scanSome();
  } catch (error) {
    console.warn(`[Flashbang] ${error}\n${error.stack}`);
    return void stopRecording("Stopped early after an error.");
  }
  rec.tick++;
  if (rec.tick % 10 === 0) player.onScreenDisplay.setActionBar(`§c● REC §f${(rec.tick / 20).toFixed(0)}s`);
  if (rec.tick >= MAX_TICKS) stopRecording("Reached the 3 minute limit.");
  else if (rec.entries >= MAX_ENTRIES || rec.clip.blocks.length >= MAX_BLOCKS) stopRecording("Stopped: the clip is full.");
}
