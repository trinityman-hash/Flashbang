import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as game from "./fake-server.mjs";
import { actorPose, cameraAt, addSample, lerpAngle } from "../BP/scripts/clip.js";
import { startRecording, stopRecording, touch, PUPPET_TAG } from "../BP/scripts/record.js";
import { session, startReplay, stopReplay, restoreWorld, seek, startFilm, endFilm } from "../BP/scripts/replay.js";
import { loadClip, saveClip, saveSettings, listClips, deleteClip, saveLook } from "../BP/scripts/storage.js";

beforeEach(() => {
  if (session) stopReplay();
  for (const c of [game.props, game.blocks, game.intervals, game.unloaded, game.structures]) c.clear();
  game.entities.length = 0;
  saveSettings({ chunks: 8, scanRadius: 4, scanHeight: 4, budget: 2000 });
});

// Stone gets broken (event), water appears (scan only), a chest is placed, a zombie walks.
function record() {
  const player = game.makePlayer("Me", { x: 0, y: 0, z: 0 });
  const zombie = game.makeEntity("minecraft:zombie", { x: 0, y: 0, z: 0 });
  game.put(1, 0, 0, "minecraft:stone");
  startRecording(player, "Clip 1");
  game.tick(10);
  touch(game.dimension, 1, 0, 0, ["minecraft:stone", {}]);
  game.put(1, 0, 0, "minecraft:air");
  zombie.location = { x: 10, y: 0, z: 0 };
  game.tick(10);
  game.put(2, 0, 0, "minecraft:water");
  game.put(3, 0, 0, "minecraft:chest", { items: 0 });
  game.tick(10);
  zombie.remove(); // the real one is gone during the replay
  return { player, clip: stopRecording() };
}

test("records, saves and reloads", () => {
  const { clip } = record();
  assert.equal(clip.length, 30);
  assert.equal(clip.blocks.length, 3);
  assert.equal(clip.actors.length, 2);
  assert.deepEqual(loadClip("Clip 1"), JSON.parse(JSON.stringify(clip)));
  assert.deepEqual(listClips(), ["Clip 1"]);
  deleteClip("Clip 1");
  assert.equal(game.props.has("fb:clip:Clip 1:0"), false);
});

test("replay rewinds, plays in slow motion and fast, then restores the world", () => {
  const { player, clip } = record();
  assert.equal(startReplay(player, clip), null);
  assert.equal(player.mode, "Creative");
  assert.equal(game.state(1, 0, 0), "minecraft:stone");
  assert.equal(game.state(2, 0, 0), "minecraft:air");
  assert.equal(game.state(3, 0, 0), "minecraft:air");
  const puppet = () => game.entities.find((e) => e.hasTag(PUPPET_TAG) && e.typeId === "minecraft:zombie");

  session.playing = true;
  session.speed = 0.5;
  game.tick(19); // t = 9.5, halfway between the last still sample and the move
  assert.equal(puppet().location.x, 5);
  assert.equal(game.state(1, 0, 0), "minecraft:stone");
  session.speed = 4;
  game.tick(10);
  assert.equal(session.t, 30);
  assert.equal(game.state(1, 0, 0), "minecraft:air");
  assert.equal(game.state(2, 0, 0), "minecraft:water");
  seek(0);
  assert.equal(game.state(1, 0, 0), "minecraft:stone");

  stopReplay();
  assert.equal(game.state(1, 0, 0), "minecraft:air");
  assert.equal(game.state(2, 0, 0), "minecraft:water");
  assert.equal(game.state(3, 0, 0), "minecraft:chest");
  assert.equal(player.mode, "Survival");
  assert.equal(game.entities.filter((e) => e.hasTag(PUPPET_TAG)).length, 0);
  assert.equal(game.props.has("fb:backup"), false);
});

test("a chest with items is never overwritten", () => {
  const { player, clip } = record();
  game.put(3, 0, 0, "minecraft:chest", { items: 5 });
  startReplay(player, clip);
  assert.equal(game.state(3, 0, 0), "minecraft:chest");
  seek(30);
  stopReplay();
  assert.equal(game.blocks.get("3,0,0").items, 5);
});

test("a quit in the middle of a replay is repaired later, also with unloaded chunks", () => {
  const { player, clip } = record();
  startReplay(player, clip);
  game.intervals.clear(); // the game closed: stopReplay never ran
  player.location = { x: 0, y: 200, z: 0 }; // high in the air
  game.unloaded.add("2,0,0");
  assert.equal(restoreWorld(), false);
  assert.equal(player.location.y, 0);
  assert.equal(player.mode, "Survival");
  player.mode = "Creative"; // the player changes mode themselves; it must stick
  restoreWorld();
  assert.equal(player.mode, "Creative");
  game.unloaded.clear();
  assert.equal(restoreWorld(), true);
  assert.equal(game.state(2, 0, 0), "minecraft:water");
  stopReplay();
});

test("replay refuses to start when the area is not loaded", () => {
  const { player, clip } = record();
  game.unloaded.add("1,0,0");
  assert.match(startReplay(player, clip), /not loaded/);
  assert.equal(game.props.has("fb:backup"), false);
});

test("large clips are split under the property limit", () => {
  const big = { name: "big", blocks: Array.from({ length: 20000 }, (_, i) => [i, "é🙂"]) };
  saveClip(big);
  assert.deepEqual(loadClip("big"), big);
});

test("pose and camera maths", () => {
  const actor = { start: 0, end: null, k: [] };
  const pose = (x) => ({ x, y: 0, z: 0, pitch: 0, yaw: 0, sneak: false });
  addSample(actor, 0, pose(0));
  assert.equal(addSample(actor, 50, pose(0)), false);
  addSample(actor, 100, pose(10));
  assert.equal(actorPose(actor, 90).x, 0); // stood still, no slow drift
  assert.equal(actorPose(actor, 99.5).x, 5);
  assert.equal(lerpAngle(170, -170, 0.5), 180);
  const cam = (t, x) => ({ t, x, y: 0, z: 0, pitch: 0, yaw: 0, fov: 70 });
  const path = [cam(0, 0), cam(10, 10), cam(20, 20), cam(30, 30)];
  assert.equal(cameraAt(path, 15).x, 15);
  assert.equal(cameraAt(path, -5).x, 0);
  assert.equal(cameraAt(path, 99).x, 30);
});

test("a torch that pops off during a rewind comes back", () => {
  const { player, clip } = record();
  game.put(1, 1, 0, "minecraft:torch");
  startReplay(player, clip);
  game.blocks.delete("1,1,0"); // the engine drops it when its support vanishes
  stopReplay();
  assert.equal(game.state(1, 1, 0), "minecraft:torch");
});

test("a clip that crosses midnight plays, and film mode ends cleanly", () => {
  const { player, clip } = record();
  clip.time = 23995;
  startReplay(player, clip);
  startFilm(null);
  game.timeouts.splice(0).forEach((fn) => fn());
  session.speed = 4;
  game.tick(70);
  assert.ok(session, "replay survived");
  endFilm();
  assert.equal(session.film, false);
  assert.equal(session.playing, false);
  assert.equal(player.lastCamera, null);
  stopReplay();
});

test("dangerous creatures get no stand-in", () => {
  const { player, clip } = record();
  clip.actors[1].type = "minecraft:tnt";
  startReplay(player, clip);
  assert.equal(game.entities.some((e) => e.typeId === "minecraft:tnt"), false);
  stopReplay();
});

test("a chosen skin is put on that player's stand-in", () => {
  const { player, clip } = record();
  saveLook("Me", { skin: 3, slim: true });
  startReplay(player, clip);
  const actor = game.entities.find((e) => e.typeId === "fb:actor");
  assert.equal(actor.properties["fb:skin"], 3);
  assert.equal(actor.properties["fb:slim"], true);
  stopReplay();
});
