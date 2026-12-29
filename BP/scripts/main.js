import { world, system, ItemStack } from "@minecraft/server";
import { touch, recordSwing, isRecording, PUPPET_TAG } from "./record.js";
import { session, restoreWorld, stopReplay, endFilm, clearFilmEffects } from "./replay.js";
import { blockAt, describe } from "./blocks.js";
import { mainMenu, togglePlay, cycleSpeed, placeCamera } from "./ui.js";

const ITEMS = ["fb:menu", "fb:play", "fb:speed", "fb:camera"];
const NEAR = [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

const report = (error) => console.warn(`[Flashbang] ${error}\n${error.stack}`);

function giveItems(player) {
  const inv = player.getComponent("minecraft:inventory").container;
  const have = new Set();
  for (let i = 0; i < inv.size; i++) have.add(inv.getItem(i)?.typeId);
  for (const id of ITEMS) {
    if (have.has(id)) continue;
    const item = new ItemStack(id);
    item.keepOnDeath = true;
    inv.addItem(item);
  }
}

world.afterEvents.itemUse.subscribe(({ source, itemStack }) => {
  const actions = {
    "fb:menu": () => mainMenu(source),
    "fb:play": () => togglePlay(source),
    "fb:speed": () => cycleSpeed(source),
    "fb:camera": () => placeCamera(source),
  };
  const action = actions[itemStack.typeId];
  if (!action) return;
  if (session && session.player.id !== source.id) return;
  if (session?.film) return endFilm();
  Promise.resolve(action()).catch(report);
});

// "/scriptevent fb:items" gives the controls again if they were lost.
system.afterEvents.scriptEventReceive.subscribe(({ id, sourceEntity }) => {
  if (id === "fb:items" && sourceEntity) giveItems(sourceEntity);
});

// While a replay is open its player may look and fly, but not change or hurt anything.
const replaying = (player) => session !== null && session.player.id === player.id;
const before = world.beforeEvents;
before.playerBreakBlock.subscribe((e) => { if (replaying(e.player)) e.cancel = true; });
before.playerInteractWithBlock.subscribe((e) => { if (replaying(e.player)) e.cancel = true; });
before.playerInteractWithEntity.subscribe((e) => { if (replaying(e.player)) e.cancel = true; });

// ---- block changes while recording ----
const around = (block, before) => {
  const { x, y, z } = block;
  for (const [dx, dy, dz] of NEAR) touch(block.dimension, x + dx, y + dy, z + dz, !dx && !dy && !dz ? before : undefined);
};
const AIR = ["minecraft:air", {}];
const after = world.afterEvents;
after.playerBreakBlock.subscribe((e) => around(e.block, [e.brokenBlockPermutation.type.id, e.brokenBlockPermutation.getAllStates()]));
after.playerPlaceBlock.subscribe((e) => around(e.block, AIR));
// Read doors, trapdoors and the like before they change.
world.beforeEvents.playerInteractWithBlock.subscribe(({ block }) => {
  if (!isRecording()) return;
  for (const [dx, dy, dz] of NEAR) {
    const b = blockAt(block.dimension, block.x + dx, block.y + dy, block.z + dz);
    if (b) touch(block.dimension, b.x, b.y, b.z, describe(b));
  }
});
after.leverAction.subscribe((e) => around(e.block));
after.buttonPush.subscribe((e) => around(e.block));
after.pistonActivate.subscribe((e) => {
  const { x, y, z } = e.block;
  for (let d = -13; d <= 13; d++) {
    touch(e.dimension, x + d, y, z);
    touch(e.dimension, x, y + d, z);
    touch(e.dimension, x, y, z + d);
  }
});
world.beforeEvents.explosion.subscribe((e) => {
  if (session) { e.setImpactedBlocks([]); return; } // replayed TNT must not damage the world
  if (!isRecording()) return;
  for (const b of e.getImpactedBlocks()) {
    const spot = blockAt(e.dimension, b.x, b.y, b.z);
    if (spot) touch(e.dimension, b.x, b.y, b.z, describe(spot));
  }
});
after.entityHitBlock.subscribe((e) => recordSwing(e.damagingEntity));
after.entityHitEntity.subscribe((e) => recordSwing(e.damagingEntity));

// ---- safety: never leave the world half rewound, never leave puppets behind ----
function removeStrayPuppets() {
  for (const id of ["overworld", "nether", "the_end"]) {
    for (const e of world.getDimension(id).getEntities({ tags: [PUPPET_TAG] })) e.remove();
  }
}

after.playerSpawn.subscribe(({ player, initialSpawn }) => {
  giveItems(player);
  if (!initialSpawn) return;
  player.camera.clear();
  clearFilmEffects(player); // in case the game closed while filming
});

after.entityLoad.subscribe(({ entity }) => {
  if (!session && entity.isValid && entity.hasTag(PUPPET_TAG)) entity.remove();
});

after.playerLeave.subscribe(({ playerName }) => {
  if (session?.player.name === playerName) stopReplay();
});

system.runInterval(() => {
  if (session) return;
  try {
    removeStrayPuppets();
    restoreWorld();
  } catch (error) {
    report(error);
  }
}, 40);
