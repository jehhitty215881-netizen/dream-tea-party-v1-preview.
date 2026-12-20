import { EQUIPMENT_SCHEMA_VERSION, EQUIPMENT_SLOTS, type EquipmentItem } from "./types";
import { validateItem } from "./equipment";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
export interface EquipmentSave {
  version: typeof EQUIPMENT_SCHEMA_VERSION;
  items: EquipmentItem[];
  updatedAt: string;
}
const STORAGE_KEY = "dream-tea-party:equipment";

export function serializeEquipment(items: readonly EquipmentItem[]): string {
  for (const item of items) {
    const errors = validateItem(item);
    if (errors.length) throw new Error("cannot-save-invalid-item:" + item.id + ":" + errors.join(","));
  }
  const save: EquipmentSave = { version: EQUIPMENT_SCHEMA_VERSION, items: structuredClone(items), updatedAt: new Date().toISOString() };
  return JSON.stringify(save);
}

export function saveEquipment(items: readonly EquipmentItem[], storage: StorageLike = localStorage): void {
  storage.setItem(STORAGE_KEY, serializeEquipment(items));
}

export function loadEquipment(storage: StorageLike = localStorage): EquipmentItem[] {
  const raw = storage.getItem(STORAGE_KEY);
  if (!raw) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new Error("equipment-save-invalid-json"); }
  if (!parsed || typeof parsed !== "object") throw new Error("equipment-save-invalid-shape");
  const record = parsed as Record<string, unknown>;
  if (record.version !== EQUIPMENT_SCHEMA_VERSION) throw new Error("equipment-save-version-unsupported:" + String(record.version));
  if (!Array.isArray(record.items)) throw new Error("equipment-save-items-invalid");
  for (const item of record.items) {
    if (!item || typeof item !== "object") throw new Error("equipment-save-item-invalid");
    const candidate = item as EquipmentItem;
    if (!EQUIPMENT_SLOTS.includes(candidate.slot)) throw new Error("equipment-save-slot-invalid");
    const errors = validateItem(candidate);
    if (errors.length) throw new Error("equipment-save-item-invalid:" + errors.join(","));
  }
  return structuredClone(record.items as EquipmentItem[]);
}
