# Equipment UI assets

Canonical slot IDs are read from `equipment-v2-draft.js`:
`head`, `necklace`, `clothing`, `ring`, `earrings`, `relic`.

## Build

```bash
python -m pip install Pillow
python scripts/build-equipment-ui-assets.py
```

Outputs:
- `png/*.png`: transparent per-sprite PNG master files.
- `equipment-ui-atlas.webp`: RGBA WebP texture atlas (2048×2048).
- `equipment-ui-atlas.json`: PixiJS-compatible spritesheet metadata.

All labels, values, set names, lock state text and item data remain dynamic. No text is baked into panel/button backgrounds.

## 9-slice insets (px)

| Sprite | Source size | Left | Top | Right | Bottom |
|---|---:|---:|---:|---:|---:|
| panel-main | 512×384 | 64 | 64 | 64 | 64 |
| panel-sub | 384×256 | 48 | 48 | 48 | 48 |
| card-stat | 320×128 | 32 | 32 | 32 | 32 |
| slot-equipped / empty | 192×192 | 32 | 32 | 32 | 32 |
| slot-selected | 192×192 | 36 | 36 | 36 | 36 |
| slot-locked | 192×192 | 28 | 28 | 28 | 28 |

Button source size: 384×112; four independent states (normal / hover / active / disabled) for enhance, equip-all, unequip-all and manage.

All icon anchors: (0.5, 0.5). Panel anchor: (0, 0). Text and values are not included in the texture atlas.
