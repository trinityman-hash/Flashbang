import { world, StructureSaveMode } from "@minecraft/server";

// Full copy (blocks and their data) of every area a replay can touch, saved in the world
// so it survives a crash. Water flows up to 8 blocks, hence the margin.
const SIZE = 32, MARGIN = 8, MAX_TILES = 48;

function tilesFor(dim, blocks) {
  const tiles = new Map();
  const { min, max } = dim.heightRange;
  const span = (v) => [Math.floor((v - MARGIN) / SIZE), Math.floor((v + MARGIN) / SIZE)];
  for (const [, x, y, z] of blocks) {
    const [x0, x1] = span(x), [y0, y1] = span(y), [z0, z1] = span(z);
    for (let tx = x0; tx <= x1; tx++)
      for (let ty = y0; ty <= y1; ty++)
        for (let tz = z0; tz <= z1; tz++) {
          const low = Math.max(min, ty * SIZE), high = Math.min(max - 1, ty * SIZE + SIZE - 1);
          if (low > high) continue;
          tiles.set(`${tx},${ty},${tz}`, {
            from: { x: tx * SIZE, y: low, z: tz * SIZE },
            to: { x: tx * SIZE + SIZE - 1, y: high, z: tz * SIZE + SIZE - 1 },
          });
        }
  }
  return [...tiles.values()].sort((a, b) => a.from.y - b.from.y);
}

const loaded = (dim, { from, to }) =>
  [from.x, to.x].every((x) => [from.z, to.z].every((z) => dim.isChunkLoaded({ x, y: from.y, z })));

// Returns the saved tiles, or a message saying why it could not be done.
export function takeSnapshot(dim, blocks) {
  const tiles = tilesFor(dim, blocks);
  if (tiles.length > MAX_TILES) return "The changes in this clip are spread too far apart to replay safely.";
  if (!tiles.every((t) => loaded(dim, t))) return "Part of the recorded area is not loaded. Stand where you recorded, then try again.";
  const saved = [];
  try {
    for (const [i, t] of tiles.entries()) {
      const id = `fb:backup_${i}`;
      world.structureManager.delete(id);
      world.structureManager.createFromWorld(id, dim, t.from, t.to, { includeEntities: false, saveMode: StructureSaveMode.World });
      saved.push({ id, ...t });
    }
  } catch (error) {
    console.warn(`[Flashbang] ${error}`);
    for (const t of saved) world.structureManager.delete(t.id);
    return "Could not back up the area, so the replay was not started.";
  }
  return saved;
}

// Returns the tiles that still have to be restored.
export function restoreSnapshot(dim, tiles) {
  return tiles.filter((t) => {
    if (!loaded(dim, t)) return true;
    try {
      world.structureManager.place(t.id, dim, t.from);
      world.structureManager.delete(t.id);
      return false;
    } catch (error) {
      console.warn(`[Flashbang] ${error}`);
      return true;
    }
  });
}
