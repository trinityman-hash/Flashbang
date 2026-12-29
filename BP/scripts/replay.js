import { world, system, GameMode, HudVisibility, HudElement, InputButton, ButtonState } from "@minecraft/server";
import { actorPose, cameraAt, lastAtOrBefore } from "./clip.js";
import { setBlock } from "./blocks.js";
import { takeSnapshot, restoreSnapshot } from "./snapshot.js";
import { writeJson, readJson, remove, settings, looks } from "./storage.js";
import { PUPPET_TAG } from "./record.js";

const BACKUP = "fb:backup";
const EQUIP_SLOTS = ["slot.weapon.mainhand", "slot.weapon.offhand", "slot.armor.head", "slot.armor.chest", "slot.armor.legs", "slot.armor.feet"];

export let session = null;

// Only creatures that cannot blow up, burn or dig get a stand-in.
const SAFE = new Set(("player armor_stand allay armadillo axolotl bat bee camel cat chicken cod cow dolphin donkey fox frog glow_squid goat " +
  "horse iron_golem llama mooshroom mule ocelot panda parrot pig polar_bear pufferfish rabbit salmon sheep sniffer snow_golem squid " +
  "strider tadpole trader_llama tropicalfish turtle villager_v2 villager wandering_trader wolf zombie husk drowned zombie_villager_v2 " +
  "skeleton stray spider cave_spider slime pillager vindicator witch piglin zombie_pigman").split(" ").map((n) => `minecraft:${n}`));

export function startReplay(player, clip) {
  const dim = world.getDimension(clip.dim);
  if (player.dimension.id !== clip.dim) return "Go to the dimension where you recorded this clip first.";
  if (readJson(BACKUP)) return "The world still has to be repaired from the last replay. Go back to that place first.";

  const blocks = takeSnapshot(dim, clip.blocks);
  if (typeof blocks === "string") return blocks;
  writeJson(BACKUP, {
    dim: clip.dim, time: world.getTimeOfDay(), blocks,
    player: { name: player.name, mode: player.getGameMode(), location: player.location, rotation: player.getRotation() },
  });

  session = { clip, dim, player, t: 0, speed: 1, playing: false, view: null, film: false, cursor: 0, looks: looks(), puppets: new Map(), ticks: 0, interval: undefined };
  session.items = new Set(dim.getEntities({ type: "minecraft:item" }).map((e) => e.id));
  try {
    player.setGameMode(GameMode.Creative); // lets you fly: the free camera
    player.addEffect("weakness", 20000000, { amplifier: 255, showParticles: false }); // no hurting pets by accident
    // Rewind the blocks to how they were when recording began.
    for (let i = clip.blocks.length - 1; i >= 0; i--) {
      const [, x, y, z, from] = clip.blocks[i];
      setBlock(dim, x, y, z, clip.palette[from]);
    }
    world.setTimeOfDay(clip.time);
    render();
    session.interval = system.runInterval(step, 1);
  } catch (error) {
    console.warn(`[Flashbang] ${error}\n${error.stack}`);
    stopReplay();
    return "The replay could not start. Your world was put back.";
  }
  return null;
}

export function stopReplay() {
  if (!session) return;
  const { player, puppets, dim, items } = session;
  if (session.interval !== undefined) system.clearRun(session.interval);
  for (const p of puppets.values()) if (p.entity.isValid) p.entity.remove();
  if (player.isValid) {
    endFilm();
    setView(null);
  }
  session = null;
  restoreWorld();
  // Blocks popping off during a rewind drop items; clear those so nothing gets duplicated.
  for (const e of dim.getEntities({ type: "minecraft:item" })) if (!items.has(e.id)) e.remove();
}

// Puts you, the blocks and the time back. Also run after a crash or a sudden quit.
export function restoreWorld() {
  const backup = readJson(BACKUP);
  if (!backup) return true;
  const dim = world.getDimension(backup.dim);
  const who = backup.player;
  const player = who && world.getAllPlayers().find((p) => p.name === who.name);
  if (player) {
    // Back to where you stood first, so leaving Creative cannot drop or suffocate you.
    player.teleport(who.location, { dimension: dim, rotation: who.rotation });
    player.setGameMode(who.mode);
    player.removeEffect("weakness");
    backup.player = null; // only once, even if some blocks are still waiting
  }
  if (backup.time !== null) world.setTimeOfDay(backup.time);
  const left = restoreSnapshot(dim, backup.blocks);
  if (left.length === 0 && !backup.player) {
    remove(BACKUP);
    return true;
  }
  writeJson(BACKUP, { ...backup, time: null, blocks: left });
  return false;
}

// Moves the world forwards or backwards to time t.
export function seek(t) {
  const s = session;
  const { clip, dim } = s;
  s.t = Math.max(0, Math.min(clip.length, t));
  while (s.cursor < clip.blocks.length && clip.blocks[s.cursor][0] <= s.t) {
    const [, x, y, z, , to] = clip.blocks[s.cursor++];
    setBlock(dim, x, y, z, clip.palette[to]);
  }
  while (s.cursor > 0 && clip.blocks[s.cursor - 1][0] > s.t) {
    const [, x, y, z, from] = clip.blocks[--s.cursor];
    setBlock(dim, x, y, z, clip.palette[from]);
  }
  render();
}

function spawnPuppet(actor, pose) {
  const isPlayer = actor.type === "minecraft:player";
  if (!SAFE.has(actor.type)) return null;
  try {
    const entity = session.dim.spawnEntity(isPlayer ? "fb:actor" : actor.type, pose);
    entity.addTag(PUPPET_TAG);
    if (actor.name) entity.nameTag = actor.name;
    if (!isPlayer) {
      // Keep real mobs harmless and still; the recording moves them.
      for (const effect of ["slowness", "weakness", "resistance", "fire_resistance"]) {
        try { entity.addEffect(effect, 20000000, { amplifier: 255, showParticles: false }); } catch {}
      }
    }
    return { entity, equipAt: -1 };
  } catch {
    return null; // some entity types cannot be spawned by add-ons
  }
}

function dress(puppet, actor) {
  const i = lastAtOrBefore(actor.equip, session.t, (e) => e[0]);
  if (i < 0 || i === puppet.equipAt) return;
  puppet.equipAt = i;
  actor.equip[i][1].forEach((item, slot) => {
    try { puppet.entity.runCommand(`replaceitem entity @s ${EQUIP_SLOTS[slot]} 0 ${item || "air"}`); } catch {}
  });
}

function render() {
  const s = session;
  s.clip.actors.forEach((actor, index) => {
    const pose = actorPose(actor, s.t);
    let puppet = s.puppets.get(index);
        if (!pose) {
      if (puppet?.entity.isValid) puppet.entity.remove();
      s.puppets.delete(index);
      return;
    }
    if (!puppet || !puppet.entity.isValid) {
      puppet = spawnPuppet(actor, pose);
      if (!puppet) return; // not loaded yet, or a type add-ons cannot spawn
      s.puppets.set(index, puppet);
    }
    const e = puppet.entity;
    if (!e.tryTeleport(pose, { rotation: { x: pose.pitch, y: pose.yaw } })) return;
    if (actor.type === "minecraft:player") {
      e.setProperty("fb:sneak", pose.sneak);
      e.setProperty("fb:moving", pose.moving && s.playing);
      e.setProperty("fb:speed", s.speed);
      const look = s.looks[actor.name];
      e.setProperty("fb:skin", look?.skin ?? 0);
      e.setProperty("fb:slim", look?.slim ?? false);
      dress(puppet, actor);
    }
  });
}

function playSwings(from, to) {
  session.clip.actors.forEach((actor, index) => {
    const e = session.puppets.get(index)?.entity;
    if (actor.type === "minecraft:player" && e?.isValid && actor.swings.some((t) => t > from && t <= to)) {
      e.playAnimation("animation.fb.actor.swing");
    }
  });
}

function step() {
  const s = session;
  if (!s.player.isValid) return stopReplay();
  try {
    s.ticks++;
    if (s.playing) {
      const from = s.t;
      seek(s.t + s.speed);
      playSwings(from, s.t);
      if (s.t >= s.clip.length) {
        s.playing = false;
        if (s.film) endFilm();
      }
    } else {
      render(); // holds mobs in place while paused
    }
    world.setTimeOfDay((s.clip.time + Math.floor(s.t)) % 24000);
    if (s.view === "path") aim(cameraAt(s.clip.cameras, s.t));
    if (s.film) {
      const sneak = s.player.isSneaking || s.player.inputInfo.getButtonState(InputButton.Sneak) === ButtonState.Pressed;
      if (s.ticks > s.filmFrom + 20 && sneak) endFilm();
    } else if (s.ticks % 5 === 0) {
      showMarkers();
      s.player.onScreenDisplay.setActionBar(`${s.playing ? "§a▶" : "§e❚❚"} §f${(s.t / 20).toFixed(1)} / ${(s.clip.length / 20).toFixed(1)}s  ${s.speed}x`);
    }
  } catch (error) {
    console.warn(`[Flashbang] ${error}\n${error.stack}`);
    s.player.sendMessage("§c[Flashbang] Replay stopped after an error.");
    stopReplay();
  }
}

function showMarkers() {
  if (session.view !== null) return;
  for (const c of session.clip.cameras) {
    try { session.player.spawnParticle("minecraft:endrod", c); } catch {}
  }
}

function aim(camera) {
  if (!camera) return;
  const { player } = session;
  player.camera.setCamera("minecraft:free", {
    location: { x: camera.x, y: camera.y, z: camera.z },
    rotation: { x: camera.pitch, y: camera.yaw },
    easeOptions: { easeTime: 0.05 }, // one tick, smooths between updates
  });
  player.camera.setFov({ fov: camera.fov });
}

// view: null = your own eyes (free flight), "path" = moving camera, number = that placed camera.
export function setView(view) {
  const s = session;
  s.view = view;
  if (view === null) {
    s.player.camera.clear();
    s.player.camera.setFov();
  } else {
    const c = view === "path" ? cameraAt(s.clip.cameras, s.t) : s.clip.cameras[view];
    s.player.camera.setCamera("minecraft:free", { location: c, rotation: { x: c.pitch, y: c.yaw } });
    s.player.camera.setFov({ fov: c.fov });
  }
}


// Touch buttons stay visible unless the player asks otherwise: they are the way to stop.
const hudElements = () => Object.values(HudElement).filter((e) => typeof e === "number" && (settings().hideTouch || e !== HudElement.TouchControls));

export function clearFilmEffects(player) {
  player.onScreenDisplay.setHudVisibility(HudVisibility.Reset);
  player.removeEffect("invisibility");
}

export function startFilm(view) {
  const s = session;
  seek(0);
  s.playing = false;
  setView(view);
  s.film = true;
  s.filmFrom = s.ticks;
  s.player.onScreenDisplay.setHudVisibility(HudVisibility.Hide, /** @type {HudElement[]} */ (hudElements()));
  s.player.addEffect("invisibility", 20000000, { showParticles: false });
  system.runTimeout(() => { if (session === s && s.film && s.filmFrom <= s.ticks - 59) s.playing = true; }, 60);
}

export function endFilm() {
  if (!session?.film) return;
  session.film = false;
  session.playing = false;
  clearFilmEffects(session.player);
  setView(null);
}
