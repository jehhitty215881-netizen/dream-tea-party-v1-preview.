# Genshin-style Equipment Core (isolated TypeScript)

This module is deliberately separate from the live Equipment V2 save schema.

## Paths
- `src/systems/equipment/types.ts`: six artifact slots, rarity, stats, sets and calculator types.
- `src/systems/equipment/equipment.ts`: validation, equip/unequip, lock, enhancement, inventory filtering/sorting and dynamic 2pc/4pc bonuses.
- `src/systems/equipment/statCalculator.ts`: final stats and expected damage estimator.
- `src/systems/equipment/storage.ts`: versioned localStorage persistence.
- `tests/equipment-system.test.ts`: runnable assertions.

## Rules
- Slots are weapon, flower, plume, sands, goblet, circlet.
- Enhancement advances one level per call; a substat roll occurs at +4/+8/+12/+16/+20. It either unlocks a new substat or upgrades an existing one.
- 2pc and 4pc bonuses activate by equipped piece count. Conditional bonuses additionally require their combat event tags.
- Percent modifiers are based on the corresponding character base stat; flat modifiers are added after percent scaling.
- Damage estimate exposes non-crit, crit and expected damage. Reaction, defense and resistance multipliers are explicit inputs.

## Run
- `npm run typecheck`
- On Node 22+: `node --experimental-strip-types tests/equipment-system.test.ts`

## Integration boundary
This is a new schema and six-slot vocabulary. Do not migrate the currently deployed Equipment V2 six-slot schema (head, necklace, clothing, ring, earrings, relic) or rewrite player saves until a separately reviewed migration and rollback plan exists. Battle system should consume `getActiveSetBonuses` and feed resulting modifiers to `calculateFinalStats`; art pipeline should map slot/set IDs to asset manifest entries without embedding text or mutable stats in images.
