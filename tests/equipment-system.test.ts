import assert from "node:assert/strict";
import { enhanceItem, equipItem, filterAndSortInventory, getActiveSetBonuses, setItemLocked } from "../src/systems/equipment/equipment.ts";
import { calculateFinalStats, estimateDamage } from "../src/systems/equipment/statCalculator.ts";
import { loadEquipment, saveEquipment, type StorageLike } from "../src/systems/equipment/storage.ts";
import type { CharacterBaseStats, EquipmentItem, EquipmentSetDefinition } from "../src/systems/equipment/types";

const sword: EquipmentItem = {
  id: "wp-001", name: "月影長劍", slot: "weapon", setId: "moon", rarity: 5, level: 0,
  mainStat: { key: "atk", kind: "flat", value: 40 },
  subStats: [{ key: "critRate", kind: "pct", value: 0.03, rolls: 1 }],
  locked: false
};
const flower: EquipmentItem = { id: "fl-001", name: "月影花", slot: "flower", setId: "moon", rarity: 5, level: 0, mainStat: { key: "hp", kind: "flat", value: 100 }, subStats: [], locked: false };\nconst sands: EquipmentItem = { id: "sa-001", name: "月影沙", slot: "sands", setId: "moon", rarity: 5, level: 0, mainStat: { key: "atk", kind: "pct", value: 0.1 }, subStats: [], locked: false };\nconst feather: EquipmentItem = {
  id: "pl-001", name: "月影羽飾", slot: "plume", setId: "moon", rarity: 5, level: 0,
  mainStat: { key: "atk", kind: "flat", value: 20 }, subStats: [], locked: false
};
let inventory = equipItem([sword, feather, flower, sands], "wp-001", "hero");
inventory = equipItem(inventory, "pl-001", "hero");\ninventory = equipItem(inventory, "fl-001", "hero");\ninventory = equipItem(inventory, "sa-001", "hero");
assert.equal(inventory.filter(x => x.equippedBy === "hero").length, 4);
inventory = setItemLocked(inventory, "wp-001", true);
assert.equal(inventory.find(x => x.id === "wp-001")?.locked, true);
const enhanced = enhanceItem(sword, () => 0.1);
assert.equal(enhanced.item.level, 1);
assert.equal(filterAndSortInventory(inventory, { slot: "weapon", rarity: 5 }).length, 1);

const sets: EquipmentSetDefinition[] = [{ id: "moon", name: "月影", bonuses: [
  { pieces: 2, stats: [{ key: "atk", kind: "pct", value: 0.18 }] },
  { pieces: 4, stats: [{ key: "critDmg", kind: "pct", value: 0.25 }], requiresTags: ["burst-hit"] }
]}];
assert.equal(getActiveSetBonuses(inventory, "hero", sets).length, 1);
assert.equal(getActiveSetBonuses(inventory, "hero", sets, ["burst-hit"]).length, 2);

const base: CharacterBaseStats = { hp: 1000, atk: 100, def: 80, critRate: 0.05, critDmg: 0.5, elementalMastery: 0, dmgBonus: 0, resPen: 0 };
const stats = calculateFinalStats(base, [
  { key: "atk", kind: "pct", value: 0.5 },
  { key: "atk", kind: "flat", value: 40 },
  { key: "critRate", kind: "pct", value: 0.2 }
]);
assert.equal(stats.atk, 190);
assert.equal(stats.critRate, 0.25);
const damage = estimateDamage({ talentMultiplier: 2, attack: stats.atk, dmgBonus: 0.2, critRate: stats.critRate, critDmg: 0.5, reactionMultiplier: 1.5 });
assert.ok(damage.expected > damage.nonCrit);

class MemoryStorage implements StorageLike {
  private values = new Map<string, string>();
  getItem(key: string): string | null { return this.values.get(key) ?? null; }
  setItem(key: string, value: string): void { this.values.set(key, value); }
}
const storage = new MemoryStorage();
saveEquipment(inventory, storage);
assert.equal(loadEquipment(storage).length, 4);
storage.setItem("dream-tea-party:equipment", JSON.stringify({ version: 999, items: [] }));
assert.throws(() => loadEquipment(storage), /version-unsupported/);

console.log("equipment-system: all assertions passed");
