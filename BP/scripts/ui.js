import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { putCamera } from "./clip.js";
import { listClips, loadClip, saveClip, deleteClip, settings, saveSettings, looks, saveLook } from "./storage.js";
import { startRecording, stopRecording, isRecording } from "./record.js";
import { session, startReplay, stopReplay, seek, setView, startFilm } from "./replay.js";

const SPEEDS = [0.1, 0.25, 0.5, 1, 2, 4];
const say = (player, text) => player.sendMessage(`§e[Flashbang] ${text}`);

async function buttons(player, title, body, list) {
  const form = new ActionFormData().title(title).body(body);
  for (const [label] of list) form.button(label);
  const res = await form.show(player);
  if (!res.canceled) await list[res.selection][1]();
}

export async function mainMenu(player) {
  if (session) {
    if (session.player.id !== player.id) return say(player, "Another player is using the replay.");
    return replayMenu(player);
  }
  if (isRecording()) return buttons(player, "Flashbang", "Recording...", [["Stop and save", () => stopRecording()]]);
  return buttons(player, "Flashbang", "", [
    ["Start recording", () => newRecording(player)],
    ["My clips", () => clipMenu(player)],
    ["Settings", () => settingsMenu(player)],
  ]);
}

async function newRecording(player) {
  let n = 1;
  const names = listClips();
  while (names.includes(`Clip ${n}`)) n++;
  startRecording(player, `Clip ${n}`);
  say(player, `Recording "Clip ${n}". Use the Flashbang item again to stop.`);
}

async function clipMenu(player) {
  const names = listClips();
  await buttons(player, "My clips", names.length ? "" : "No clips yet.", [...names.map((name) => /** @type {[string, () => any]} */ ([name, () =>
    buttons(player, name, "", [
      ["Open replay", () => {
        const clip = loadClip(name);
        const problem = clip ? startReplay(player, clip) : "That clip could not be read.";
        if (problem) say(player, problem);
        else say(player, "Replay ready. Double-tap jump to fly. Use the Flashbang item for controls.");
      }],
      ["Delete", () => buttons(player, "Delete?", name, [["Yes, delete", () => deleteClip(name)], ["No", () => {}]])],
    ])])), ["Back", () => mainMenu(player)]]);
}

async function settingsMenu(player) {
  const cfg = settings();
  const res = await new ModalFormData()
    .title("Settings")
    .slider("Players and mobs: distance in chunks", 1, 8, { valueStep: 1, defaultValue: cfg.chunks })
    .slider("Block scan: distance in blocks", 4, 48, { valueStep: 4, defaultValue: cfg.scanRadius })
    .slider("Block scan: blocks up and down", 4, 24, { valueStep: 4, defaultValue: cfg.scanHeight })
    .slider("Blocks checked per tick (lower if it lags)", 200, 3000, { valueStep: 200, defaultValue: cfg.budget })
    .toggle("Film: also hide touch buttons (you may not be able to stop early)", { defaultValue: cfg.hideTouch })
    .show(player);
  if (res.canceled) return;
  const [chunks, scanRadius, scanHeight, budget, hideTouch] = res.formValues;
  saveSettings({ chunks: Number(chunks), scanRadius: Number(scanRadius), scanHeight: Number(scanHeight), budget: Number(budget), hideTouch: Boolean(hideTouch) });
}

export function togglePlay(player) {
  if (!session) return say(player, "Open a replay first.");
  if (!session.playing && session.t >= session.clip.length) seek(0);
  session.playing = !session.playing;
}

export function cycleSpeed(player) {
  if (!session) return say(player, "Open a replay first.");
  session.speed = SPEEDS[(SPEEDS.indexOf(session.speed) + 1) % SPEEDS.length];
  say(player, `Speed ${session.speed}x`);
}

export function placeCamera(player, fov = 70) {
  if (!session) return say(player, "Open a replay first, then place cameras.");
  if (session.view !== null) return say(player, "Go back to free camera first.");
  const l = player.getHeadLocation(), r = player.getRotation();
  putCamera(session.clip, { t: Math.round(session.t), x: l.x, y: l.y, z: l.z, pitch: r.x, yaw: r.y, fov });
  saveClip(session.clip);
  say(player, `Camera placed at ${(session.t / 20).toFixed(1)}s (${session.clip.cameras.length} total).`);
}

async function replayMenu(player) {
  await buttons(player, "Replay", `${(session.t / 20).toFixed(1)}s of ${(session.clip.length / 20).toFixed(1)}s, speed ${session.speed}x`, [
    [session.playing ? "Pause" : "Play", () => togglePlay(player)],
    ["Speed and time", () => timeMenu(player)],
    ["Cameras", () => cameraMenu(player)],
    ["Player skins", () => skinMenu(player)],
    ["Film (hides all buttons)", () => filmStart(player)],
    ["Close replay", () => stopReplay()],
  ]);
}

async function skinMenu(player) {
  const names = [...new Set(session.clip.actors.filter((a) => a.type === "minecraft:player").map((a) => a.name))];
  await buttons(player, "Player skins", "Pick who to change.", [...names.map((name) => /** @type {[string, () => any]} */ ([name, () => skinChoice(player, name)])), ["Back", () => replayMenu(player)]]);
}

async function skinChoice(player, name) {
  const look = looks()[name] ?? { skin: 0, slim: false };
  const res = await new ModalFormData()
    .title(name)
    .dropdown("Skin", ["Steve", ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => `Skin slot ${i}`)], { defaultValueIndex: look.skin })
    .toggle("Slim arms (Alex style)", { defaultValue: look.slim })
    .show(player);
  if (res.canceled || !session) return;
  const [skin, slim] = res.formValues;
  saveLook(name, { skin: Number(skin), slim: Boolean(slim) });
  session.looks = looks();
}

async function timeMenu(player) {
  const res = await new ModalFormData()
    .title("Speed and time")
    .dropdown("Speed", SPEEDS.map((s) => `${s}x`), { defaultValueIndex: SPEEDS.indexOf(session.speed) })
    .slider("Jump to second", 0, Math.max(1, Math.ceil(session.clip.length / 20)), { valueStep: 1, defaultValue: Math.floor(session.t / 20) })
    .show(player);
  if (res.canceled || !session) return;
  const [speed, second] = res.formValues;
  session.speed = SPEEDS[Number(speed)];
  if (second !== Math.floor(session.t / 20)) seek(Number(second) * 20);
}

async function cameraMenu(player) {
  const cams = session.clip.cameras;
  await buttons(player, "Cameras", "A camera is saved at the current replay time. Two or more make a moving path.", [
    ["Place camera here", () => placeWithZoom(player)],
    ["Free camera", () => setView(null)],
    ...(cams.length >= 2 ? [["Follow moving path", () => setView("path")]] : []),
    ...cams.map((c, i) => [`Camera ${i + 1}  (${(c.t / 20).toFixed(1)}s)`, () =>
      buttons(player, `Camera ${i + 1}`, "", [
        ["Look through it", () => setView(i)],
        ["Delete it", () => { setView(null); session.clip.cameras.splice(i, 1); saveClip(session.clip); }],
      ])]),
  ]);
}

async function placeWithZoom(player) {
  if (session.view !== null) setView(null);
  const res = await new ModalFormData()
    .title("Place camera")
    .slider("Zoom (field of view, smaller = closer)", 30, 110, { valueStep: 5, defaultValue: 70 })
    .show(player);
  if (!res.canceled && session) placeCamera(player, Number(res.formValues[0]));
}

async function filmStart(player) {
  await buttons(player, "Film", "Start your screen recorder first. The clip plays from the beginning. To stop early, sneak or use the held item.", [
    ...(session.clip.cameras.length >= 2 ? [/** @type {[string, () => any]} */ (["Film along moving path", () => startFilm("path")])] : []),
    ["Film current view", () => startFilm(session.view)],
    ["Back", () => replayMenu(player)],
  ]);
}
