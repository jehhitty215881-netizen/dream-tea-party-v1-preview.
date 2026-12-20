import { Assets, NineSliceSprite, Spritesheet, Texture } from 'pixi.js';

export const EQUIPMENT_UI_ATLAS_JSON = './assets/ui/equipment-inventory/equipment-ui-atlas.json';

export const EQUIPMENT_SLOT_KEYS = [
  'head',
  'necklace',
  'clothing',
  'ring',
  'earrings',
  'relic',
] as const;

export type EquipmentSlotKey = (typeof EQUIPMENT_SLOT_KEYS)[number];

export const EQUIPMENT_NINE_SLICE = {
  'panel-main': { left: 64, top: 64, right: 64, bottom: 64 },
  'panel-sub': { left: 48, top: 48, right: 48, bottom: 48 },
  'card-stat': { left: 32, top: 32, right: 32, bottom: 32 },
  'slot-equipped': { left: 32, top: 32, right: 32, bottom: 32 },
  'slot-empty': { left: 32, top: 32, right: 32, bottom: 32 },
  'slot-selected': { left: 36, top: 36, right: 36, bottom: 36 },
  'slot-locked': { left: 28, top: 28, right: 28, bottom: 28 },
} as const;

let atlasPromise: Promise<Spritesheet> | undefined;

export function loadEquipmentUiAtlas(): Promise<Spritesheet> {
  atlasPromise ??= Assets.load<Spritesheet>(EQUIPMENT_UI_ATLAS_JSON);
  return atlasPromise;
}

export async function createEquipmentSlotTexture(
  slot: EquipmentSlotKey,
): Promise<Texture> {
  const atlas = await loadEquipmentUiAtlas();
  const texture = atlas.textures[`slot-${slot}`];
  if (!texture) throw new Error(`Missing equipment slot sprite: ${slot}`);
  return texture;
}

export async function createEquipmentPanel(
  key: keyof typeof EQUIPMENT_NINE_SLICE,
  width: number,
  height: number,
): Promise<NineSliceSprite> {
  const atlas = await loadEquipmentUiAtlas();
  const texture = atlas.textures[key];
  if (!texture) throw new Error(`Missing nine-slice sprite: ${key}`);
  const inset = EQUIPMENT_NINE_SLICE[key];
  const panel = new NineSliceSprite({
    texture,
    leftWidth: inset.left,
    topHeight: inset.top,
    rightWidth: inset.right,
    bottomHeight: inset.bottom,
  });
  panel.width = width;
  panel.height = height;
  return panel;
}

export async function createEquipmentButtonTexture(
  name: 'enhance' | 'equip-all' | 'unequip-all' | 'manage',
  state: 'normal' | 'hover' | 'active' | 'disabled',
): Promise<Texture> {
  const atlas = await loadEquipmentUiAtlas();
  const texture = atlas.textures[`${name}--${state}`];
  if (!texture) throw new Error(`Missing equipment button: ${name}--${state}`);
  return texture;
}
