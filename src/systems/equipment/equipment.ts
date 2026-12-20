import { EQUIPMENT_SLOTS, type EquipmentFilter, type EquipmentItem, type EquipmentSetDefinition, type EquipmentSlot, type EquipmentSortKey, type StatValue } from "./types";

export type RandomSource = () => number;
export type EnhanceResult = { item: EquipmentItem; action: "upgraded" | "unlocked"; stat: StatValue };

/** Deep-copy helper keeps all inventory operations immutable. */
const copy = <T>(value: T): T => structuredClone(value);
const isValidSlot = (slot: string): slot is EquipmentSlot => (EQUIPMENT_SLOTS as readonly string[]).includes(slot);

export function validateItem(item: EquipmentItem): string[] {
  const errors: string[] = [];
  if (!item.id.trim()) errors.push("item-id-required");
  if (!isValidSlot(item.slot)) errors.push("invalid-slot");
  if (!Number.isInteger(item.rarity) || item.rarity < 1 || item.rarity > 5) errors.push("invalid-rarity");
  if (!Number.isInteger(item.level) || item.level < 0 || item.level > 20) errors.push("invalid-level");
  if (!item.mainStat || !item.mainStat.key || !["flat", "pct"].includes(item.mainStat.kind) || !Number.isFinite(item.mainStat.value)) errors.push("invalid-main-stat");
  if (!Array.isArray(item.subStats) || item.subStats.length > 4) errors.push("invalid-substats");
  const seen = new Set<string>();
  for (const stat of item.subStats ?? []) {
    const id = stat.key;
    if (seen.has(id)) errors.push("duplicate-substat:" + id);
    seen.add(id);
    if (!Number.isFinite(stat.value) || stat.value < 0 || !Number.isInteger(stat.rolls) || stat.rolls < 1) errors.push("invalid-substat:" + id);
  }
  return errors;
}

export function equipItem(inventory: readonly EquipmentItem[], itemId: string, characterId: string): EquipmentItem[] {
  if (!characterId.trim()) throw new Error("character-id-required");
  const target = inventory.find(item => item.id === itemId);
  if (!target) throw new Error("item-not-found");
  if (validateItem(target).length) throw new Error("invalid-item");
  return inventory.map(item => {
    const next = copy(item);
    if (next.id === itemId) next.equippedBy = characterId;
    else if (next.slot === target.slot && next.equippedBy === characterId) delete next.equippedBy;
    return next;
  });
}

export function unequipItem(inventory: readonly EquipmentItem[], itemId: string): EquipmentItem[] {
  if (!inventory.some(item => item.id === itemId)) throw new Error("item-not-found");
  return inventory.map(item => {
    const next = copy(item);
    if (next.id === itemId) delete next.equippedBy;
    return next;
  });
}

export function setItemLocked(inventory: readonly EquipmentItem[], itemId: string, locked: boolean): EquipmentItem[] {
  if (!inventory.some(item => item.id === itemId)) throw new Error("item-not-found");
  return inventory.map(item => item.id === itemId ? { ...item, locked } : copy(item));
}

const ROLL_KEYS = ["hp", "atk", "def", "critRate", "critDmg", "elementalMastery", "dmgBonus", "resPen"] as const;

/** Each +4 level milestone grants one roll; deterministic RNG can be injected for tests. */
export function enhanceItem(item: EquipmentItem, random: RandomSource = Math.random): EnhanceResult {
  const errors = validateItem(item);
  if (errors.length) throw new Error("invalid-item:" + errors.join(","));
  if (item.level >= 20) throw new Error("max-level");
  const next = copy(item);
  next.level = Math.min(20, next.level + 1);
  const milestone = next.level % 4 === 0;
  if (!milestone) return { item: next, action: "upgraded", stat: { ...next.mainStat, value: 0 } };

  const unlocked = new Set(next.subStats.map(stat => stat.key));
  const available = ROLL_KEYS.filter(key => !unlocked.has(key));
  if (next.subStats.length < 4 && available.length && random() < 0.5) {
    const key = available[Math.floor(random() * available.length)]!;
    const stat = { key, kind: key === "hp" || key === "atk" || key === "def" || key === "elementalMastery" ? "flat" as const : "pct" as const, value: 1, rolls: 1 };
    next.subStats.push(stat);
    return { item: next, action: "unlocked", stat: { key: stat.key, kind: stat.kind, value: stat.value } };
  }
  if (next.subStats.length === 0) {
    const key = available[Math.floor(random() * available.length)]!;
    const stat = { key, kind: key === "hp" || key === "atk" || key === "def" || key === "elementalMastery" ? "flat" as const : "pct" as const, value: 1, rolls: 1 };
    next.subStats.push(stat);
    return { item: next, action: "unlocked", stat: { key: stat.key, kind: stat.kind, value: stat.value } };
  }
  const index = Math.min(next.subStats.length - 1, Math.floor(random() * next.subStats.length));
  const chosen = next.subStats[index]!;
  chosen.value += 1;
  chosen.rolls += 1;
  return { item: next, action: "upgraded", stat: { key: chosen.key, kind: chosen.kind, value: chosen.value } };
}

export function filterAndSortInventory(
  inventory: readonly EquipmentItem[],
  filter: EquipmentFilter = {},
  sort: EquipmentSortKey = "rarity",
  direction: "asc" | "desc" = "desc"
): EquipmentItem[] {
  const filtered = inventory.filter(item =>
    (!filter.slot || item.slot === filter.slot) &&
    (!filter.rarity || item.rarity === filter.rarity) &&
    (!filter.mainStat || item.mainStat.key === filter.mainStat) &&
    (filter.locked === undefined || item.locked === filter.locked) &&
    (!filter.setId || item.setId === filter.setId)
  );
  return filtered.sort((a, b) => {
    const av = sort === "name" ? a.name : sort === "atk" ? (a.subStats.find(x => x.key === "atk")?.value ?? 0) : sort === "hp" ? (a.subStats.find(x => x.key === "hp")?.value ?? 0) : a[sort];
    const bv = sort === "name" ? b.name : sort === "atk" ? (b.subStats.find(x => x.key === "atk")?.value ?? 0) : sort === "hp" ? (b.subStats.find(x => x.key === "hp")?.value ?? 0) : b[sort];
    const result = typeof av === "string" && typeof bv === "string" ? av.localeCompare(bv) : Number(av) - Number(bv);
    return direction === "asc" ? result : -result;
  });
}

export function countSetPieces(inventory: readonly EquipmentItem[], characterId: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of inventory) if (item.equippedBy === characterId) counts[item.setId] = (counts[item.setId] ?? 0) + 1;
  return counts;
}

export function getActiveSetBonuses(
  inventory: readonly EquipmentItem[], characterId: string,
  definitions: readonly EquipmentSetDefinition[], combatTags: readonly string[] = []
): StatValue[] {
  const counts = countSetPieces(inventory, characterId);
  const result: StatValue[] = [];
  for (const definition of definitions) {
    const count = counts[definition.id] ?? 0;
    for (const bonus of definition.bonuses) {
      if (count < bonus.pieces) continue;
      if (bonus.requiresTags?.some(tag => !combatTags.includes(tag))) continue;
      result.push(...copy(bonus.stats));
    }
  }
  return result;
}
