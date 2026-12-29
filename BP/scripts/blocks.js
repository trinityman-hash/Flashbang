import { BlockPermutation, SignSide } from "@minecraft/server";

export function blockAt(dim, x, y, z) {
  try {
    const { min, max } = dim.heightRange;
    if (y < min || y >= max) return undefined;
    return dim.getBlock({ x, y, z }); // undefined when the chunk is not loaded
  } catch {
    return undefined;
  }
}

export const describe = (block) => [block.typeId, block.permutation.getAllStates()];

// Chests, furnaces, signs and the like hold data that a rewrite would destroy.
export function holdsData(block) {
  // Empty chests and blank signs are safe to rewrite; filled ones are never touched.
  const box = block.getComponent("minecraft:inventory")?.container;
  if (box && box.emptySlotsCount < box.size) return true;
  const sign = block.getComponent("minecraft:sign");
  return !!sign && [SignSide.Front, SignSide.Back].some((side) => sign.getText(side) || sign.getRawText(side));
}

// Returns "ok", "protected" (left alone on purpose) or "unloaded".
export function setBlock(dim, x, y, z, [type, states]) {
  const block = blockAt(dim, x, y, z);
  if (!block) return "unloaded";
  if (holdsData(block)) return "protected";
  try {
    block.setPermutation(BlockPermutation.resolve(type, states));
    return "ok";
  } catch {
    return "protected";
  }
}
