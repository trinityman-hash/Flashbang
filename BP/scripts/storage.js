import { world } from "@minecraft/server";
import { splitText } from "./clip.js";

// Dynamic property strings are limited to 32767 bytes; names with emoji can take 4 bytes per char.
const PART = 8000;

export function writeJson(key, value) {
  const parts = splitText(JSON.stringify(value), PART);
  const old = Number(world.getDynamicProperty(key) ?? 0);
  parts.forEach((p, i) => world.setDynamicProperty(`${key}:${i}`, p));
  for (let i = parts.length; i < old; i++) world.setDynamicProperty(`${key}:${i}`, undefined);
  world.setDynamicProperty(key, parts.length);
}

export function readJson(key) {
  const count = Number(world.getDynamicProperty(key) ?? -1);
  if (count < 0) return undefined;
  let text = "";
  for (let i = 0; i < count; i++) text += world.getDynamicProperty(`${key}:${i}`) ?? "";
  return JSON.parse(text);
}

export function remove(key) {
  const count = Number(world.getDynamicProperty(key) ?? 0);
  for (let i = 0; i < count; i++) world.setDynamicProperty(`${key}:${i}`, undefined);
  world.setDynamicProperty(key, undefined);
}

export const listClips = () => readJson("fb:index") ?? [];

export function saveClip(clip) {
  writeJson(`fb:clip:${clip.name}`, clip);
  const names = listClips();
  if (!names.includes(clip.name)) writeJson("fb:index", [...names, clip.name]);
}

export const loadClip = (name) => readJson(`fb:clip:${name}`);

export function deleteClip(name) {
  remove(`fb:clip:${name}`);
  writeJson("fb:index", listClips().filter((n) => n !== name));
}

export const settings = () => ({ chunks: 4, scanRadius: 16, scanHeight: 8, budget: 600, hideTouch: false, ...(readJson("fb:settings") ?? {}) });
// Chosen look per player name: { skin: 0 (Steve) to 8, slim: boolean }.
export const looks = () => readJson("fb:looks") ?? {};
export const saveLook = (name, look) => writeJson("fb:looks", { ...looks(), [name]: look });

export const saveSettings = (s) => writeJson("fb:settings", s);
