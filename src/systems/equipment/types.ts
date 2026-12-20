export const EQUIPMENT_SCHEMA_VERSION = 1 as const;

export const EQUIPMENT_SLOTS = ["weapon", "flower", "plume", "sands", "goblet", "circlet"] as const;
export type EquipmentSlot = (typeof EQUIPMENT_SLOTS)[number];
export type Rarity = 1 | 2 | 3 | 4 | 5;
export type StatKey = "hp" | "atk" | "def" | "critRate" | "critDmg" | "elementalMastery" | "dmgBonus" | "resPen";
export type StatKind = "flat" | "pct";
export type StatValue = { key: StatKey; kind: StatKind; value: number };
export type MainStat = StatValue;
export interface SubStat extends StatValue { rolls: number }
export interface EquipmentItem {
  id: string;
  name: string;
  slot: EquipmentSlot;
  setId: string;
  rarity: Rarity;
  level: number;
  mainStat: MainStat;
  subStats: SubStat[];
  locked: boolean;
  equippedBy?: string;
}
export interface SetBonus {
  pieces: 2 | 4;
  stats: StatValue[];
  /** Optional combat tags required for a conditional effect to be active. */
  requiresTags?: string[];
}
export interface EquipmentSetDefinition {
  id: string;
  name: string;
  bonuses: readonly SetBonus[];
}
export interface CharacterBaseStats {
  hp: number; atk: number; def: number;
  critRate: number; critDmg: number; elementalMastery: number;
  dmgBonus: number; resPen: number;
}
export interface FinalStats extends CharacterBaseStats {}
export type EquipmentFilter = {
  slot?: EquipmentSlot;
  rarity?: Rarity;
  mainStat?: StatKey;
  locked?: boolean;
  setId?: string;
};
export type EquipmentSortKey = "level" | "rarity" | "name" | "atk" | "hp";
export interface DamageEstimateInput {
  talentMultiplier: number;
  attack: number;
  dmgBonus: number;
  critRate: number;
  critDmg: number;
  defenseMultiplier?: number;
  resistance?: number;
  resPen?: number;
  reactionMultiplier?: number;
  expectedCrit?: boolean;
}
export interface DamageEstimate {
  nonCrit: number;
  crit: number;
  expected: number;
}
