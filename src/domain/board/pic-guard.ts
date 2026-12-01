import type { EntityId } from "../common/types";
import type { ItemAsset } from "../item/item-asset";

/**
 * Who a task's PIC may not lose: anyone already on it who still has asset
 * lines of this task in their name. Taking them off the PIC would leave work
 * on them that the task no longer says is theirs, so their lines have to move
 * first. Nobody is added this way: someone with lines who is not on the PIC
 * yet can stay off it.
 */
export function lockedPicHolders(itemId: EntityId, current: readonly EntityId[], assets: readonly Pick<ItemAsset, "itemId" | "assigneeIds">[]): Set<EntityId> {
  const holders = new Set<EntityId>();
  for (const line of assets) if (line.itemId === itemId) for (const id of line.assigneeIds) holders.add(id);
  return new Set(current.filter((id) => holders.has(id)));
}

/** Of a PIC change, the people it would take off who still hold lines: empty when it may go ahead. */
export function picRemovalsRefused(itemId: EntityId, before: readonly EntityId[], after: readonly EntityId[], assets: readonly Pick<ItemAsset, "itemId" | "assigneeIds">[]): EntityId[] {
  const locked = lockedPicHolders(itemId, before, assets);
  return before.filter((id) => locked.has(id) && !after.includes(id));
}

/** Refused: a PIC change that would take off someone who still has asset lines on the task. */
export class PicHoldsAssetsError extends Error {
  constructor(readonly userIds: EntityId[], names: string[]) {
    super(`${listNames(names)} ${names.length === 1 ? "has" : "have"} assets on this task. Move them first.`);
    this.name = "PicHoldsAssetsError";
  }
}

function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "Someone";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
