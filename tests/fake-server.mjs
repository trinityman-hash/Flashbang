// A tiny stand-in for the game, enough to run the add-on logic in Node.
export const props = new Map(), blocks = new Map(), entities = [], intervals = new Map(), timeouts = [];
let ids = 0, run = 0, time = 1000;
export const unloaded = new Set();
export const structures = new Map();
const inside = (k, a, b) => { const [x, y, z] = k.split(",").map(Number); return x >= a.x && x <= b.x && y >= a.y && y <= b.y && z >= a.z && z <= b.z; };

export const key = (x, y, z) => `${x},${y},${z}`;
export const state = (x, y, z) => blocks.get(key(x, y, z))?.type ?? "minecraft:air";
export const put = (x, y, z, type, extra = {}) => blocks.set(key(x, y, z), { type, states: {}, ...extra });

export const BlockPermutation = { resolve: (type, states) => ({ type, states }) };

function makeBlock(x, y, z) {
  const b = () => blocks.get(key(x, y, z));
  return {
    x, y, z,
    get typeId() { return b()?.type ?? "minecraft:air"; },
    get permutation() { return { getAllStates: () => b()?.states ?? {} }; },
    getComponent: (id) => (id === "minecraft:inventory" && b()?.items !== undefined
      ? { container: { size: 27, emptySlotsCount: 27 - b().items } } : undefined),
    setPermutation: ({ type, states }) => blocks.set(key(x, y, z), { type, states }),
  };
}

export function makeEntity(typeId, location) {
  const tags = new Set();
  const e = {
    id: String(++ids), typeId, location: { ...location }, rotation: { x: 0, y: 0 }, nameTag: "", isSneaking: false, isValid: true, properties: {},
    getRotation: () => e.rotation, teleport: (p, o) => { e.location = { ...p }; e.rotation = o?.rotation ?? e.rotation; }, inputInfo: { getButtonState: () => "Released" }, addTag: (t) => tags.add(t), hasTag: (t) => tags.has(t),
    getComponent: () => undefined, addEffect() {}, removeEffect() {}, runCommand() {}, playAnimation() {},
    setProperty: (k, v) => (e.properties[k] = v),
    tryTeleport: (p, o) => { e.location = { x: p.x, y: p.y, z: p.z }; e.rotation = o.rotation; return true; },
    remove: () => { e.isValid = false; entities.splice(entities.indexOf(e), 1); },
  };
  entities.push(e);
  return e;
}

export const dimension = {
  id: "minecraft:overworld", heightRange: { min: -64, max: 320 },
  getBlock: ({ x, y, z }) => (unloaded.has(key(x, y, z)) ? undefined : makeBlock(x, y, z)),
  getEntities: (o = {}) => entities.filter((e) => (!o.type || e.typeId === o.type) && (!o.tags || o.tags.every((t) => e.hasTag(t)))),
  isChunkLoaded: ({ x, z }) => ![...unloaded].some((k) => { const [ux, , uz] = k.split(",").map(Number); return ux >> 4 === x >> 4 && uz >> 4 === z >> 4; }),
  spawnEntity: (type, pos) => makeEntity(type, pos),
};

export function makePlayer(name, location) {
  const p = makeEntity("minecraft:player", location);
  Object.assign(p, {
    name, dimension, mode: "Survival", log: [],
    getGameMode: () => p.mode, setGameMode: (m) => (p.mode = m),
    sendMessage: (m) => p.log.push(m), spawnParticle() {},
    getHeadLocation: () => ({ ...p.location, y: p.location.y + 1.62 }),
    camera: { setCamera: (preset, o) => (p.lastCamera = o), clear: () => (p.lastCamera = null), setFov() {} },
    onScreenDisplay: { setActionBar() {}, setHudVisibility: (v) => (p.hud = v) },
  });
  return p;
}

const signal = { subscribe() {} };
const events = new Proxy({}, { get: () => signal });
export const world = {
  afterEvents: events, beforeEvents: events,
  getDynamicProperty: (k) => props.get(k),
  setDynamicProperty: (k, v) => {
    if (typeof v === "string" && Buffer.byteLength(v) > 32767) throw new Error("property too long");
    v === undefined ? props.delete(k) : props.set(k, v);
  },
  getDimension: () => dimension,
  getAllPlayers: () => entities.filter((e) => e.typeId === "minecraft:player" && e.name),
  getTimeOfDay: () => time,
  setTimeOfDay: (t) => { if (t < 0 || t >= 24000) throw new Error("time out of range"); time = t; },
  structureManager: {
    delete: (id) => structures.delete(id),
    createFromWorld: (id, dim, from, to) => structures.set(id, { from, to, saved: new Map([...blocks].filter(([k]) => inside(k, from, to)).map(([k, v]) => [k, { ...v }])) }),
    place: (id) => {
      const { from, to, saved } = structures.get(id);
      for (const k of [...blocks.keys()]) if (inside(k, from, to)) blocks.delete(k);
      for (const [k, v] of saved) blocks.set(k, { ...v });
    },
  },
};
export const system = {
  runInterval: (fn) => (intervals.set(++run, fn), run), clearRun: (id) => intervals.delete(id),
  runTimeout: (fn) => timeouts.push(fn),
};
export const tick = (n = 1) => { for (let i = 0; i < n; i++) for (const fn of [...intervals.values()]) fn(); };

export const GameMode = { Creative: "Creative" };
export const HudVisibility = { Hide: 0, Reset: 1 };
export const HudElement = { 0: "PaperDoll", PaperDoll: 0, 3: "TouchControls", TouchControls: 3 };
export const InputButton = { Sneak: "Sneak" };
export const ButtonState = { Pressed: "Pressed" };
export const SignSide = { Front: "Front", Back: "Back" };
export const StructureSaveMode = { World: "World" };
export const EquipmentSlot = {};
