/* Dream Tea Party — Equipment System V2 integration draft
 * Isolated from the live game. No automatic save migration or combat hooks are installed.
 * See docs/equipment-v2-handoff.md before integrating.
 */
(function (root) {
  'use strict';
  const DC = root.DC = root.DC || {};
  if (DC.EquipV2Draft) return;

  const VERSION = 2;
  const MAX_ITEMS = 3000;
  const SALVAGE_WARNING_AT = 2700;
  const SLOTS = Object.freeze([
    { id: 'head', name: '頭飾', icon: '✧' },
    { id: 'necklace', name: '項鍊', icon: '◈' },
    { id: 'clothing', name: '服飾', icon: '♜' },
    { id: 'ring', name: '戒指', icon: '◇' },
    { id: 'earrings', name: '耳飾', icon: '❖' },
    { id: 'relic', name: '聖物', icon: '☼' }
  ]);
  const RARITY = Object.freeze({ R: 1, SR: 2, SSR: 3, UR: 4 });
  const SUBSTAT_COUNT = Object.freeze({ R: 1, SR: 2, SSR: 3, UR: 4 });
  const SUBSTAT_POOL = Object.freeze([
    'atkPct', 'hpPct', 'defPct', 'critRate', 'critDamage',
    'speed', 'effectHit', 'effectResist', 'energyRegen', 'healingBonus'
  ]);
  // Equipment-only rarity table. Never merge this into character gacha CFG.rar / D.RAR.
  const DROP_RATES = Object.freeze({ UR: 0.02, SR: 0.12, R: 0.36 });
  const SETS = Object.freeze({
    moonflower: {
      name: '月影花冠',
      two: { stat: 'critRate', value: 5, unit: '%' },
      four: { trigger: 'crit', effect: 'attackUp', value: 10, turns: 2 },
      support: { puzzle: [false, false], chain: [false, false], tap: [false, false], auto: [true, true] }
    },
    ember: {
      name: '赤焰茶晶',
      two: { stat: 'dotDamage', value: 10, unit: '%' },
      four: { trigger: 'dotTick', chance: 20, effect: 'bonusDotHit', value: 1 },
      support: { puzzle: [true, false], chain: [true, false], tap: [true, false], auto: [true, true] }
    },
    starmetal: {
      name: '星月秘銀',
      two: { stat: 'energyRegen', value: 10, unit: '%' },
      four: { trigger: 'ultimate', effect: 'speedUp', value: 10, turns: 2 },
      support: { puzzle: [false, false], chain: [false, false], tap: [false, false], auto: [true, true] }
    },
    rose: {
      name: '皇家薔薇',
      two: { stat: 'hpPct', value: 12, unit: '%' },
      four: { trigger: 'hitTaken', effect: 'shield', value: 8, basis: 'maxHpPct' },
      support: { puzzle: [true, false], chain: [true, false], tap: [true, false], auto: [true, true] }
    },
    butterfly: {
      name: '幻蝶夢境',
      two: { stat: 'effectHit', value: 10, unit: '%' },
      four: { trigger: 'controlSuccess', effect: 'teamSpeedUp', value: 5, turns: 1 },
      support: { puzzle: [false, false], chain: [false, false], tap: [false, false], auto: [true, true] }
    },
    whiteTea: {
      name: '聖潔白茶',
      two: { stat: 'healingBonus', value: 10, unit: '%' },
      four: { trigger: 'healAlly', effect: 'targetDamageReduction', value: 10, turns: 1 },
      // Four-piece hooks are verified in auto battle; puzzle / chain / tap remain unsupported.
      support: { puzzle: [true, false], chain: [true, false], tap: [true, false], auto: [true, true] }
    }
  });
  const LEGACY_SLOT_MAP = Object.freeze({ w: 'ring', a: 'clothing', x: 'necklace', r1: 'earrings', r2: 'relic' });
  const LEGACY_TYPE_MAP = Object.freeze({ w: 'ring', a: 'clothing', x: 'necklace' });
  const OLD_SLOT_ORDER = Object.freeze(['w', 'a', 'x', 'r1', 'r2']);

  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function hash32(input) {
    let h = 2166136261;
    for (let i = 0; i < input.length; i++) { h ^= input.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  /* Same algorithm as the game's own mulberry32 (index.html). Use DC.mulberry32 when present so there is a single source. */
  function mulberry32Local(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function seeded(seed) { return (typeof DC.mulberry32 === 'function' ? DC.mulberry32 : mulberry32Local)(seed); }
  function substatCount(rarity) { return SUBSTAT_COUNT[rarity] || 0; }
  // Substats are percentage-point values; statBonus converts them to ratios once.
  // Ranges are intentionally narrow and rarity-scaled to stay below the legacy main-stat scale.
  const SUBSTAT_ROLL_RANGE = Object.freeze({
    R: Object.freeze([1.0, 1.5]),
    SR: Object.freeze([1.5, 2.0]),
    SSR: Object.freeze([2.0, 2.5]),
    UR: Object.freeze([2.5, 3.0])
  });
  function rollSubstats(rarity, seed, exclude) {
    const pool = SUBSTAT_POOL.filter(k => !(exclude || []).includes(k));
    const rng = seeded(hash32(String(seed)));
    const range = SUBSTAT_ROLL_RANGE[rarity];
    const out = [];
    if (!range) return out;
    while (out.length < Math.min(substatCount(rarity), pool.length)) {
      const i = Math.floor(rng() * pool.length);
      const stat = pool.splice(i, 1)[0];
      // 0.1-point increments keep display and combat deterministic across reloads.
      const steps = Math.round((range[1] - range[0]) * 10);
      const value = Math.round((range[0] + Math.floor(rng() * (steps + 1)) / 10) * 10) / 10;
      out.push({ stat, value });
    }
    return out;
  }
  function setSupport(mode) {
    const result = {};
    Object.keys(SETS).forEach(id => {
      const s = SETS[id], flags = s.support[mode] || [false, false];
      result[id] = {
        two: { active: !!flags[0], effect: s.two },
        four: { active: !!flags[1], effect: s.four }
      };
    });
    return result;
  }
  function activeSetEffects(setId, pieceCount, mode) {
    const set = SETS[setId];
    if (!set) return [];
    const support = set.support[mode] || [false, false];
    const out = [];
    if (pieceCount >= 2) out.push({ threshold: 2, effect: set.two, active: !!support[0] });
    if (pieceCount >= 4) out.push({ threshold: 4, effect: set.four, active: !!support[1] });
    return out;
  }

  /* Resolve equipped set counts for a character. This is runtime-only battle data;
   * it is never written back into the save. Unsupported stats stay inactive rather
   * than being aliased to a superficially similar mechanic. */
  function combatSetBonuses(save, characterId, mode) {
    // Use the same ownership/slot/UID validation as inventory and set previews.
    // A stale or malformed equipped reference must never grant a combat bonus.
    const gear = save && save.gear;
    const counts = countEquippedSets(gear, characterId);
    const active = {};
    Object.keys(SETS).forEach(id => {
      const flags = (SETS[id].support[mode] || [false, false]);
      const n = counts[id] || 0;
      active[id + '2'] = n >= 2 && !!flags[0];
      active[id + '4'] = n >= 4 && !!flags[1];
    });
    return { counts: Object.assign({}, counts), active };
  }

  /* V2 combat bridge for migrated legacy gear.
   * Legacy main stats are stored as percentage points (e.g. atk: 3 = +3%).
   * Substat values are intentionally ignored until their balance ranges are approved.
   * This replaces, rather than stacks with, the legacy owned[].eq bonus path.
   */
  function bonusForCharacter(save, characterId) {
    // Keep the legacy combat bridge on the same strict UID/slot/value validation
    // as the V2 stat preview; malformed or stale references grant no stats.
    return statBonus(save && save.gear, characterId);
  }
  function rollEquipmentRarity(rng) {
    const r = (rng || Math.random)();
    if (r < DROP_RATES.UR) return 'UR';
    if (r < DROP_RATES.UR + DROP_RATES.SR) return 'SR';
    if (r < DROP_RATES.UR + DROP_RATES.SR + DROP_RATES.R) return 'R';
    return null;
  }

  /* Refund is a one-time reconstruction from the old enhancement formula:
   * each level costs baseGold * level (cumulative base * L(L+1)/2).
   * eqLv is keyed by item ID, so refund once per ID, never once per instance.
   * Callers must pass the actual historical ENH constants and audited item definitions.
   */
  function calculateEnhancementRefund(eqLv, legacyItems, enh) {
    const goldByRarity = enh && enh.gold || {};
    const max = Math.max(0, Number(enh && enh.max) || 0);
    const result = { gold: 0, entries: [], warnings: [] };   // gold only: duplicate items are NOT refunded (decision 2026-12-19)
    Object.keys(eqLv || {}).sort().forEach(id => {
      const level = Math.max(0, Math.min(max, Number(eqLv[id]) | 0));
      if (!level) return;
      const def = legacyItems && legacyItems[id];
      if (!def || !Object.prototype.hasOwnProperty.call(goldByRarity, def.rar)) {
        result.warnings.push('missing-refund-definition:' + id);
        return;
      }
      const gold = Number(goldByRarity[def.rar]) * level * (level + 1) / 2;
      result.gold += gold;
      result.entries.push({ legacyId: id, rarity: def.rar, level, gold });
    });
    return result;
  }

  /* Pure migration preview: returns a cloned save; never writes storage.
   * Existing equipped copies are assigned first in stable character/slot order.
   * Any over-equipped references beyond the old inventory count are unequipped, not duplicated.
   * Unworn runes are assigned in sorted item-ID order, alternating earrings then relic.
   */
  function migratePreview(oldSave, legacyItems, enh) {
    if (!oldSave || typeof oldSave !== 'object' || !oldSave.owned) throw new Error('invalid-save');
    const next = clone(oldSave);
    if (next.eqv >= VERSION || (next.gear && next.gear.version >= VERSION)) {
      return { save: next, alreadyMigrated: true, report: { created: 0, equipped: 0, warnings: [] } };
    }
    const defs = legacyItems || {};
    const inv = oldSave.inv && typeof oldSave.inv === 'object' ? oldSave.inv : {};
    const warnings = [], released = [];
    const allocations = Object.create(null);
    const equippedByCharacter = Object.create(null);
    let created = 0, equipped = 0;

    Object.keys(inv).sort().forEach(id => {
      const def = defs[id], count = Math.max(0, Math.min(999, Number(inv[id]) | 0));
      if (!count) return;
      if (!def) { warnings.push('missing-legacy-definition:' + id); return; }
      const validRarity = RARITY[def.rar] ? def.rar : 'R';
      if (def.rar === 'SSR') warnings.push('legacy-SSR-preserved:' + id);
      const slot = LEGACY_TYPE_MAP[def.slot] || (def.slot === 'rune' ? null : null);
      if (def.slot !== 'rune' && !slot) { warnings.push('unmapped-legacy-slot:' + id); return; }
      allocations[id] = { def, count, validRarity, slot, assigned: [] };
    });

    // Allocate equipped references first; r1/r2 have explicit target slots.
    Object.keys(oldSave.owned).sort().forEach(charId => {
      const oldEq = oldSave.owned[charId] && oldSave.owned[charId].eq || {};
      const mapped = {};
      OLD_SLOT_ORDER.forEach(oldSlot => {
        const oldId = oldEq[oldSlot], rec = allocations[oldId];
        if (!oldId) return;
        if (!rec) { warnings.push('missing-equipped-item:' + charId + ':' + oldSlot + ':' + oldId); released.push({ char: charId, slot: oldSlot, item: oldId, reason: 'missing-item' }); return; }
        const targetSlot = LEGACY_SLOT_MAP[oldSlot];
        if (oldSlot === 'r1' || oldSlot === 'r2') {
          if (rec.def.slot !== 'rune') { warnings.push('equipped-slot-type-mismatch:' + charId + ':' + oldSlot); released.push({ char: charId, slot: oldSlot, item: oldId, reason: 'slot-type-mismatch' }); return; }
        } else if (rec.slot !== targetSlot) {
          warnings.push('equipped-slot-type-mismatch:' + charId + ':' + oldSlot); released.push({ char: charId, slot: oldSlot, item: oldId, reason: 'slot-type-mismatch' }); return;
        }
        if (rec.assigned.length >= rec.count) {
          warnings.push('over-equipped-unequipped:' + charId + ':' + oldSlot + ':' + oldId); released.push({ char: charId, slot: oldSlot, item: oldId, reason: 'over-equipped' }); return;
        }
        const ordinal = rec.assigned.length + 1;
        const uid = 'legacy_' + oldId + '_' + String(ordinal).padStart(3, '0');
        rec.assigned.push({ uid, slot: targetSlot, equippedBy: charId });
        mapped[targetSlot] = uid;
        equipped++;
      });
      if (Object.keys(mapped).length) equippedByCharacter[charId] = mapped;
    });

    // Allocate all remaining inventory copies; unassigned runes alternate earrings/relic.
    let runeTurn = 0;
    Object.keys(allocations).sort().forEach(id => {
      const rec = allocations[id];
      while (rec.assigned.length < rec.count) {
        const ordinal = rec.assigned.length + 1;
        const uid = 'legacy_' + id + '_' + String(ordinal).padStart(3, '0');
        let slot = rec.slot;
        if (rec.def.slot === 'rune') { slot = runeTurn % 2 === 0 ? 'earrings' : 'relic'; runeTurn++; }
        rec.assigned.push({ uid, slot, equippedBy: null });
      }
    });

    const gear = { version: VERSION, items: {}, equipped: {}, migration: {} };
    Object.keys(allocations).sort().forEach(id => {
      const rec = allocations[id];
      rec.assigned.forEach((a, index) => {
        const seed = id + ':' + (index + 1);
        gear.items[a.uid] = {
          id: a.uid, legacyId: id, name: rec.def.name || id, slot: a.slot,
          rarity: rec.validRarity, setId: null,
          // Preserve the old base stat only; never migrate the enhanced statOf() result.
          mainStat: clone(rec.def.stat || {}), subStats: rollSubstats(rec.validRarity, seed),
          locked: false, legacyEnhancementLevel: Math.max(0, Math.min(5, Number(oldSave.eqLv && oldSave.eqLv[id]) | 0)),
          createdAt: 0, source: 'legacy-migration'
        };
        created++;
      });
    });
    gear.equipped = equippedByCharacter;   // lives in S.gear (cleanSave rebuilds owned[], so nothing V2 may live there)
    if (Object.keys(gear.items).length > MAX_ITEMS) warnings.push('inventory-exceeds-cap:' + Object.keys(gear.items).length + '/' + MAX_ITEMS + '; salvage legacy gear before committing');

    const refund = calculateEnhancementRefund(oldSave.eqLv || {}, defs, enh || { max: 5, gold: { R: 2000, SR: 5000, UR: 12000 } });
    gear.migration = {
      version: VERSION, completed: true,
      legacySlotMap: clone(LEGACY_SLOT_MAP),
      runeInventoryRule: 'sorted-id-alternating-earrings-relic',
      overEquipRule: 'keep-stable-first-references-within-owned-count; unequip-excess',
      refund: { gold: refund.gold, entries: refund.entries, warnings: refund.warnings, claimed: true },
      released,
      backup: { goldBefore: Number(oldSave.gold) || 0, inv: clone(oldSave.inv || {}), eqLv: clone(oldSave.eqLv || {}), equipped: clone(Object.fromEntries(Object.keys(oldSave.owned).map(id => [id, oldSave.owned[id].eq || {}]))) }
    };
    next.gear = gear;
    next.eqv = VERSION;
    return {
      save: next, alreadyMigrated: false,
      report: { created, equipped, warnings, released, refund }
    };
  }

  /* Atomic in-place commit onto the live save object `s`.
   * Everything (gear, eqv flag, gold refund, legacy eq release, eqLv clear) is built on a clone first and only
   * copied onto `s` at the very end, so a throw leaves `s` completely untouched. The caller saves once afterwards:
   * refund + eqv=2 therefore always land in the same save. Old inv / eq / eqLv are kept in gear.migration.backup. */
  function commit(s, legacyItems, enh) {
    if (!s || typeof s !== 'object' || !s.owned) return { ok: false, err: 'invalid-save' };
    const hasEqv = Number(s.eqv) >= VERSION;
    const hasGear = !!(s.gear && Number(s.gear.version) >= VERSION);
    if (hasEqv && hasGear) return { ok: true, already: true };
    // A single migration marker means the save is inconsistent. Never retry and risk a second refund.
    if (hasEqv !== hasGear) return { ok: false, err: 'inconsistent-migration-markers' };
    let r;
    try { r = migratePreview(s, legacyItems, enh); } catch (e) { return { ok: false, err: 'migrate-failed:' + (e && e.message) }; }
    if (r.alreadyMigrated) return { ok: false, err: 'unexpected-already-migrated' };
    if (r.report.warnings.some(w => String(w).startsWith('inventory-exceeds-cap:'))) return { ok: false, err: 'inventory-exceeds-cap', warnings: r.report.warnings.slice() };
    const n = r.save, gold = Number(r.report.refund.gold) || 0;
    // Missing balances retain the legacy zero default; malformed non-empty values fail closed.
    const currentGold = s.gold == null ? 0 : Number(s.gold);
    if (!Number.isFinite(currentGold) || currentGold < 0 || currentGold > 1e9) {
      return { ok: false, err: 'invalid-gold-balance' };
    }
    // Lifetime payout never exceeds the computed refund: gold already paid and not yet clawed back by a rollback is deducted.
    const paidBefore = Math.max(0, Number(s.eqRefundPaid) || 0), payout = Math.max(0, gold - paidBefore);
    // Never record a full refund when the gold cap would silently truncate it.
    // Reject the whole migration so the user can spend gold or receive a separately
    // reviewed overflow policy before trying again.
    if (!Number.isSafeInteger(gold) || gold < 0 || payout > 1e9 - currentGold) {
      return { ok: false, err: 'refund-exceeds-gold-cap', required: payout, available: 1e9 - currentGold };
    }
    const newGold = currentGold + payout;
    // legacy per-character eq: drop only the released references; everything else stays valid for the old UI
    r.report.released.forEach(x => { const o = n.owned[x.char]; if (o && o.eq) { delete o.eq[x.slot]; if (!Object.keys(o.eq).length) delete o.eq; } });
    // --- point of no return: plain assignments, no throwing code below ---
    for (const id of Object.keys(n.owned)) s.owned[id] = n.owned[id];
    s.gear = n.gear; s.eqv = VERSION; s.gold = newGold; s.eqLv = {};
    s.eqRefund = { gold, paid: payout, entries: r.report.refund.entries, claimed: true };
    s.eqRefundPaid = paidBefore + payout;
    return { ok: true, report: r.report };
  }

  /* Emergency rollback to the pre-migration (legacy) save shape.
   * - restores legacy inv / eqLv / per-character eq from gear.migration.backup
   * - claws back the refund gold that was actually paid (never more than the current balance; any shortfall stays
   *   recorded in s.eqRefundPaid, so a later re-migration pays only the difference: lifetime refund <= computed refund)
   * - gear obtained AFTER the migration (drops, grants) would be lost, so it is refused unless opts.force is set
   * Built on a clone and applied with plain assignments at the end: a failure leaves `s` untouched. */
  function rollback(s, opts) {
    opts = opts || {};
    if (!s || typeof s !== 'object' || !s.owned) return { ok: false, err: 'invalid-save' };
    const gear = s.gear, bk = gear && gear.migration && gear.migration.backup;
    if (!(Number(s.eqv) >= VERSION) || !gear || !bk || typeof bk !== 'object') return { ok: false, err: 'no-backup' };
    if (!bk.inv || typeof bk.inv !== 'object' || !bk.eqLv || typeof bk.eqLv !== 'object' || !bk.equipped || typeof bk.equipped !== 'object') return { ok: false, err: 'backup-corrupt' };
    const currentGold = s.gold == null ? 0 : Number(s.gold);
    if (!Number.isFinite(currentGold) || currentGold < 0 || currentGold > 1e9) return { ok: false, err: 'invalid-gold-balance' };
    const items = (gear && gear.items) || {};
    const newItems = Object.keys(items).filter(id => !items[id] || items[id].source !== 'legacy-migration').length;
    if (newItems > 0 && !opts.force) return { ok: false, err: 'would-lose-new-items', count: newItems };
    const paid = Math.max(0, Number(s.eqRefundPaid) || 0), claw = Math.min(currentGold, paid);
    const owned = {};
    Object.keys(s.owned).forEach(id => {
      const o = clone(s.owned[id]), eq = bk.equipped[id];
      if (eq && typeof eq === 'object' && Object.keys(eq).length) o.eq = clone(eq); else delete o.eq;
      owned[id] = o;
    });
    // --- plain assignments below ---
    for (const id of Object.keys(owned)) s.owned[id] = owned[id];
    s.inv = clone(bk.inv); s.eqLv = clone(bk.eqLv);
    s.gold = currentGold - claw; s.eqRefundPaid = paid - claw;
    delete s.gear; delete s.eqv; delete s.eqRefund;
    return { ok: true, clawedBack: claw, unrecoveredRefund: paid - claw, lostNewItems: newItems };
  }


  const SLOT_IDS = new Set(SLOTS.map(x => x.id));
  function v2Ready(save) {
    return !!(save && Number(save.eqv) >= VERSION && save.gear && Number(save.gear.version) >= VERSION &&
      save.gear.items && typeof save.gear.items === 'object' && !Array.isArray(save.gear.items) &&
      save.gear.equipped && typeof save.gear.equipped === 'object' && !Array.isArray(save.gear.equipped));
  }
  function locateUid(equipped, uid) {
    const found = [];
    Object.keys(equipped || {}).sort().forEach(charId => {
      const slots = equipped[charId] || {};
      Object.keys(slots).sort().forEach(slot => {
        if (slots[slot] === uid) found.push({ characterId: charId, slot });
      });
    });
    return found;
  }
  function validateOwnership(save) {
    const errors = [], refs = Object.create(null);
    if (!v2Ready(save)) return { ok: false, errors: ['v2-save-not-ready'] };
    if (!save.owned || typeof save.owned !== 'object' || Array.isArray(save.owned)) {
      return { ok: false, errors: ['invalid-owned-map'] };
    }

    Object.keys(save.gear.equipped).sort().forEach(charId => {
      const slots = save.gear.equipped[charId];
      if (!slots || typeof slots !== 'object' || Array.isArray(slots)) {
        errors.push('invalid-equipped-slot-map:' + charId);
        return;
      }
      if (!Object.prototype.hasOwnProperty.call(save.owned, charId)) {
        errors.push('unknown-character:' + charId);
      }
      Object.keys(slots).sort().forEach(slot => {
        const uid = slots[slot];
        if (typeof uid !== 'string' || !uid.trim()) {
          errors.push('invalid-equipped-uid:' + charId + ':' + slot);
          return;
        }
        if (!SLOT_IDS.has(slot)) errors.push('invalid-equipped-slot:' + charId + ':' + slot);
        if (!Object.prototype.hasOwnProperty.call(save.gear.items, uid)) {
          errors.push('missing-equipped-item:' + charId + ':' + slot + ':' + uid);
          return;
        }
        const item = save.gear.items[uid];
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          errors.push('invalid-equipped-item-record:' + charId + ':' + slot + ':' + uid);
          return;
        }
        if (item.id !== uid) errors.push('equipped-item-id-mismatch:' + charId + ':' + slot + ':' + uid);
        if (item.slot !== slot) errors.push('equipped-slot-mismatch:' + charId + ':' + slot + ':' + uid);
        (refs[uid] = refs[uid] || []).push(charId + ':' + slot);
      });
    });
    Object.keys(refs).forEach(uid => {
      if (refs[uid].length > 1) errors.push('duplicate-equipped-reference:' + uid);
    });
    return { ok: errors.length === 0, errors };
  }
  function equip(save, characterId, uid) {
    if (!v2Ready(save)) return { ok: false, err: 'v2-save-not-ready' };
    if (!save.owned || !Object.prototype.hasOwnProperty.call(save.owned, characterId)) return { ok: false, err: 'character-not-owned' };
    const item = save.gear.items[uid];
    if (!item) return { ok: false, err: 'item-not-owned' };
    if (typeof uid !== 'string' || !uid.trim() || !item || typeof item !== 'object' || Array.isArray(item) || item.id !== uid) {
      return { ok: false, err: 'item-identity-mismatch' };
    }
    if (!SLOT_IDS.has(item.slot)) return { ok: false, err: 'invalid-item-slot' };
    if (item.locked === true) return { ok: false, err: 'locked' };
    const audit = validateOwnership(save);
    if (!audit.ok) return { ok: false, err: 'equipment-ownership-corrupt', details: audit.errors };
    const slot = item.slot, currentUid = (save.gear.equipped[characterId] || {})[slot];
    if (currentUid && save.gear.items[currentUid] && save.gear.items[currentUid].locked === true) return { ok: false, err: 'locked-slot' };
    const next = clone(save);
    let movedFrom = null;
    Object.keys(next.gear.equipped).forEach(cid => {
      const slots = next.gear.equipped[cid] || {};
      Object.keys(slots).forEach(s => {
        if (slots[s] === uid) { delete slots[s]; movedFrom = { characterId: cid, slot: s }; }
      });
      if (!Object.keys(slots).length) delete next.gear.equipped[cid];
    });
    next.gear.equipped[characterId] = next.gear.equipped[characterId] || {};
    const replacedUid = next.gear.equipped[characterId][slot] || null;
    next.gear.equipped[characterId][slot] = uid;
    return { ok: true, save: next, slot, uid, replacedUid, movedFrom };
  }
  function unequip(save, characterId, slot) {
    if (!v2Ready(save)) return { ok: false, err: 'v2-save-not-ready' };
    if (!save.owned || !Object.prototype.hasOwnProperty.call(save.owned, characterId)) return { ok: false, err: 'character-not-owned' };
    if (!SLOT_IDS.has(slot)) return { ok: false, err: 'invalid-slot' };
    const audit = validateOwnership(save);
    if (!audit.ok) return { ok: false, err: 'equipment-ownership-corrupt', details: audit.errors };
    const current = save.gear.equipped[characterId] || {};
    const uid = current[slot];
    if (!uid) return { ok: false, err: 'slot-empty' };
    if (save.gear.items[uid] && save.gear.items[uid].locked === true) return { ok: false, err: 'locked' };
    const next = clone(save);
    delete next.gear.equipped[characterId][slot];
    if (!Object.keys(next.gear.equipped[characterId]).length) delete next.gear.equipped[characterId];
    return { ok: true, save: next, characterId, slot, uid };
  }
  function setLocked(save, uid, locked) {
    if (!v2Ready(save)) return { ok: false, err: 'v2-save-not-ready' };
    if (!Object.prototype.hasOwnProperty.call(save.gear.items, uid)) return { ok: false, err: 'item-not-owned' };
    const item = save.gear.items[uid];
    if (typeof uid !== 'string' || !uid.trim() || !item || typeof item !== 'object' || Array.isArray(item) || item.id !== uid) {
      return { ok: false, err: 'item-identity-mismatch' };
    }
    if (typeof locked !== 'boolean') return { ok: false, err: 'invalid-lock-value' };
    const audit = validateOwnership(save);
    if (!audit.ok) return { ok: false, err: 'equipment-ownership-corrupt', details: audit.errors };
    const next = clone(save);
    next.gear.items[uid].locked = locked;
    return { ok: true, save: next, uid, locked };
  }

  function grantItem(save, definition, uid) {
    if (!v2Ready(save)) return { ok: false, err: 'v2-save-not-ready' };
    if (!definition || typeof definition !== 'object' || Array.isArray(definition)) return { ok: false, err: 'invalid-item-definition' };
    if (typeof uid !== 'string' || !uid.trim() || uid.length > 120) return { ok: false, err: 'invalid-item-uid' };
    if (Object.prototype.hasOwnProperty.call(save.gear.items, uid)) return { ok: false, err: 'duplicate-item-uid' };
    if (Object.keys(save.gear.items).length >= MAX_ITEMS) return { ok: false, err: 'inventory-full', limit: MAX_ITEMS };
    if (!SLOT_IDS.has(definition.slot)) return { ok: false, err: 'invalid-item-slot' };
    if (!Object.prototype.hasOwnProperty.call(RARITY, definition.rarity)) return { ok: false, err: 'invalid-item-rarity' };
    if (definition.setId != null && !Object.prototype.hasOwnProperty.call(SETS, definition.setId)) return { ok: false, err: 'invalid-set-id' };
    const mainStat = definition.mainStat && typeof definition.mainStat === 'object' && !Array.isArray(definition.mainStat) ? definition.mainStat : {};
    const subStats = Array.isArray(definition.subStats) ? definition.subStats : [];
    if (subStats.length > substatCount(definition.rarity)) return { ok: false, err: 'too-many-substats' };
    const seen = new Set();
    for (const s of subStats) {
      if (!s || !SUBSTAT_POOL.includes(s.stat) || seen.has(s.stat)) return { ok: false, err: 'invalid-substat' };
      seen.add(s.stat);
      if (s.value !== null && s.value !== undefined && !Number.isFinite(Number(s.value))) return { ok: false, err: 'invalid-substat-value' };
    }
    for (const key of Object.keys(mainStat)) {
      if (!Number.isFinite(Number(mainStat[key]))) return { ok: false, err: 'invalid-main-stat' };
    }
    const next = clone(save);
    next.gear.items[uid] = {
      id: uid,
      name: String(definition.name || '未命名裝備').slice(0, 80),
      slot: definition.slot,
      rarity: definition.rarity,
      setId: definition.setId || null,
      mainStat: clone(mainStat),
      subStats: clone(subStats).map(s => ({ stat: s.stat, value: s.value == null ? null : Number(s.value) })),
      locked: false,
      createdAt: definition.createdAt == null ? Date.now() : (Number.isFinite(Number(definition.createdAt)) ? Number(definition.createdAt) : Date.now()),
      source: String(definition.source || 'unknown').slice(0, 40)
    };
    return { ok: true, save: next, uid, item: next.gear.items[uid] };
  }

  // V2 enhancement/salvage deliberately reuses the live legacy economy values:
  // +20% main-stat multiplier per level (max +5), same-rarity/slot/set/name spare copy,
  // and existing R/SR/UR salvage returns. Null substats remain null and are never fabricated.
  const ENHANCEMENT = Object.freeze({ max: 5, per: 0.2, substatPer: 0.5, gold: { R: 2000, SR: 5000, UR: 12000 } });
  const SALVAGE = Object.freeze({ R: { gold: 800, leaf: 0 }, SR: { gold: 0, leaf: 1 }, UR: { gold: 0, leaf: 3 } });

  function equippedUidSet(gear) {
    const used = new Set();
    Object.keys((gear && gear.equipped) || {}).forEach(charId => {
      Object.keys(gear.equipped[charId] || {}).forEach(slot => used.add(gear.equipped[charId][slot]));
    });
    return used;
  }
  function sameEnhancementFamily(a, b) {
    return !!a && !!b && a.id !== b.id && a.slot === b.slot && a.rarity === b.rarity &&
      (a.setId || null) === (b.setId || null) && a.name === b.name;
  }
  function enhancementCost(item) {
    const base = item && ENHANCEMENT.gold[item.rarity];
    const level = Math.max(0, Math.min(ENHANCEMENT.max, Number(item && item.enhancementLevel) || 0));
    return Number.isFinite(base) ? base * (level + 1) : null;
  }
  function enhanceItem(save, uid) {
    if (!v2Ready(save)) return { ok: false, err: 'v2-save-not-ready' };
    // 規格:裝備不可強化、洗練、升級或重新隨機(副屬性取得後固定)。保留函式只為相容,一律拒絕。
    return { ok: false, err: 'enhancement-disabled' };
    // eslint-disable-next-line no-unreachable
    const item = save.gear.items[uid];
    if (!item || item.id !== uid) return { ok: false, err: 'item-not-owned' };
    if (item.locked === true) return { ok: false, err: 'locked' };
    if (!Object.prototype.hasOwnProperty.call(ENHANCEMENT.gold, item.rarity)) return { ok: false, err: 'rarity-not-enhanceable' };
    const level = Math.max(0, Math.min(ENHANCEMENT.max, Number(item.enhancementLevel) || 0));
    if (level >= ENHANCEMENT.max) return { ok: false, err: 'max' };
    const used = equippedUidSet(save.gear);
    const material = Object.keys(save.gear.items).sort().map(id => save.gear.items[id]).find(other =>
      !used.has(other.id) && other.locked !== true && sameEnhancementFamily(item, other));
    if (!material) return { ok: false, err: 'copy' };
    const cost = enhancementCost(item);
    const gold = save.gold == null ? 0 : Number(save.gold);
    if (!Number.isFinite(gold) || gold < 0) return { ok: false, err: 'invalid-gold-balance' };
    if (gold < cost) return { ok: false, err: 'gold', need: cost };
    const next = clone(save);
    next.gold = gold - cost;
    const upgraded = next.gear.items[uid];
    upgraded.enhancementLevel = level + 1;
    // Each successful enhancement adds +0.5 percentage points to every
    // numeric substat. Null/legacy placeholders remain inert and untouched.
    upgraded.subStats = (Array.isArray(upgraded.subStats) ? upgraded.subStats : []).map(sub => {
      if (!sub || sub.value === null || sub.value === undefined) return sub;
      const value = Number(sub.value);
      if (!Number.isFinite(value) || value <= 0 || value > 100) return sub;
      return Object.assign({}, sub, { value: Math.round((value + ENHANCEMENT.substatPer) * 10) / 10 });
    });
    delete next.gear.items[material.id];
    return { ok: true, save: next, uid, level: level + 1, consumedUid: material.id, gold: cost };
  }
  function salvageItem(save, uid) {
    if (!v2Ready(save)) return { ok: false, err: 'v2-save-not-ready' };
    const item = save.gear.items[uid];
    if (!item || item.id !== uid) return { ok: false, err: 'item-not-owned' };
    if (item.locked === true) return { ok: false, err: 'locked' };
    if (equippedUidSet(save.gear).has(uid)) return { ok: false, err: 'equipped' };
    const reward = SALVAGE[item.rarity];
    if (!reward) return { ok: false, err: 'rarity-not-salvageable' };
    const gold = save.gold == null ? 0 : Number(save.gold);
    const leaf = save.leaf == null ? 0 : Number(save.leaf);
    if (!Number.isFinite(gold) || gold < 0 || !Number.isFinite(leaf) || leaf < 0) return { ok: false, err: 'invalid-resource-balance' };
    const next = clone(save);
    delete next.gear.items[uid];
    next.gold = gold + reward.gold;
    next.leaf = leaf + reward.leaf;
    return { ok: true, save: next, uid, gold: reward.gold, leaf: reward.leaf };
  }


  function salvageMany(save, filter) {
    if (!v2Ready(save)) return { ok: false, err: 'v2-save-not-ready' };
    const f = filter && typeof filter === 'object' ? filter : {};
    const rarity = f.rarity || null;
    if (rarity && !Object.prototype.hasOwnProperty.call(SALVAGE, rarity)) return { ok: false, err: 'rarity-not-salvageable' };
    const audit = validateOwnership(save);
    if (!audit.ok) return { ok: false, err: 'equipment-ownership-corrupt', details: audit.errors };
    const used = equippedUidSet(save.gear);
    const candidates = Object.keys(save.gear.items).sort().filter(uid => {
      const item = save.gear.items[uid];
      return item && (!rarity || item.rarity === rarity) && item.locked !== true &&
        !used.has(uid) && !!SALVAGE[item.rarity];
    });
    const limit = Math.max(0, Math.min(MAX_ITEMS, Number.isInteger(f.limit) ? f.limit : candidates.length));
    const removed = candidates.slice(0, limit);
    const goldBalance = save.gold == null ? 0 : Number(save.gold);
    const leafBalance = save.leaf == null ? 0 : Number(save.leaf);
    if (!Number.isFinite(goldBalance) || goldBalance < 0 || !Number.isFinite(leafBalance) || leafBalance < 0) {
      return { ok: false, err: 'invalid-resource-balance' };
    }
    let gold = 0, leaf = 0;
    removed.forEach(uid => { const reward = SALVAGE[save.gear.items[uid].rarity]; gold += reward.gold || 0; leaf += reward.leaf || 0; });
    const next = clone(save);
    removed.forEach(uid => { delete next.gear.items[uid]; });
    next.gold = goldBalance + gold;
    next.leaf = leafBalance + leaf;
    return { ok: true, save: next, removed, count: removed.length, gold, leaf,
      skipped: Object.keys(save.gear.items).length - removed.length };
  }

  function inventoryStatus(save) {
    if (!v2Ready(save)) return { ok: false, err: 'v2-save-not-ready' };
    const count = Object.keys(save.gear.items).length;
    return { ok: true, count, limit: MAX_ITEMS, remaining: Math.max(0, MAX_ITEMS - count),
      nearLimit: count >= SALVAGE_WARNING_AT, full: count >= MAX_ITEMS };
  }

  function trimInventory(save, limit) {
    if (!v2Ready(save)) return { ok: false, err: 'v2-save-not-ready' };
    limit = limit == null ? MAX_ITEMS : Math.max(0, Math.floor(Number(limit)));
    if (!Number.isFinite(limit)) return { ok: false, err: 'invalid-limit' };
    const ids = Object.keys(save.gear.items);
    if (ids.length <= limit) return { ok: true, save: clone(save), removed: [], count: ids.length };
    const audit = validateOwnership(save);
    if (!audit.ok) return { ok: false, err: 'equipment-ownership-corrupt', details: audit.errors };
    const equipped = equippedUidSet(save.gear);
    const locked = ids.filter(uid => save.gear.items[uid] && save.gear.items[uid].locked === true);
    const protectedCount = ids.filter(uid => equipped.has(uid) || (save.gear.items[uid] && save.gear.items[uid].locked === true)).length;
    if (protectedCount > limit) return { ok: false, err: 'protected-items-exceed-limit', protectedCount, limit };
    const priority = uid => {
      const item = save.gear.items[uid] || {};
      return [equipped.has(uid) ? 1 : 0, item.locked === true ? 1 : 0, RARITY[item.rarity] || 0,
        Number.isFinite(Number(item.createdAt)) ? Number(item.createdAt) : 0, String(uid)];
    };
    ids.sort((a,b) => {
      const A=priority(a), B=priority(b);
      for (let i=0;i<A.length;i++) {
        if (A[i] === B[i]) continue;
        if (i < 4) return B[i] - A[i];
        return String(B[i]).localeCompare(String(A[i]));
      }
      return 0;
    });
    const keep = new Set(ids.slice(0, limit)), next = clone(save), removed = [];
    Object.keys(next.gear.items).forEach(uid => { if (!keep.has(uid)) { delete next.gear.items[uid]; removed.push(uid); } });
    return { ok: true, save: next, removed, count: limit, protectedCount, lockedCount: locked.length };
  }

  const PREF_WEIGHTS = Object.freeze({
    output: { hp:0.1, atk:1, def:0.1, critRate:0.9, critDamage:0.8, speed:0.55, effectHit:0.25, effectResist:0.05, energyRegen:0.35, healingBonus:0.05 },
    survival: { hp:0.9, atk:0.1, def:0.85, critRate:0.05, critDamage:0.05, speed:0.45, effectHit:0.05, effectResist:0.75, energyRegen:0.2, healingBonus:0.2 },
    support: { hp:0.45, atk:0.2, def:0.35, critRate:0.05, critDamage:0.05, speed:0.9, effectHit:0.75, effectResist:0.45, energyRegen:0.85, healingBonus:0.85 }
  });
  const ROLE_WEIGHTS = Object.freeze({
    '主C': { hp:0.25, atk:1, def:0.2, critRate:0.95, critDamage:0.85, speed:0.5, effectHit:0.15, effectResist:0.05, energyRegen:0.45, healingBonus:0.0 },
    '副C': { hp:0.35, atk:0.9, def:0.3, critRate:0.8, critDamage:0.7, speed:0.55, effectHit:0.3, effectResist:0.15, energyRegen:0.55, healingBonus:0.1 },
    '輔助': { hp:0.65, atk:0.25, def:0.55, critRate:0.05, critDamage:0.05, speed:0.85, effectHit:0.55, effectResist:0.55, energyRegen:0.8, healingBonus:0.9 },
    '特殊': { hp:0.5, atk:0.55, def:0.4, critRate:0.35, critDamage:0.3, speed:0.7, effectHit:0.75, effectResist:0.5, energyRegen:0.65, healingBonus:0.35 }
  });
  const STAT_SCORE_MAP = Object.freeze({ hp:'hp', hpPct:'hp', atk:'atk', atkPct:'atk', def:'def', defPct:'def',
    critRate:'critRate', critDamage:'critDamage', speed:'speed', effectHit:'effectHit',
    effectResist:'effectResist', energyRegen:'energyRegen', healingBonus:'healingBonus' });
  function scoreItem(item, role, preference) {
    if (!item) return 0;
    const pref = PREF_WEIGHTS[preference] || PREF_WEIGHTS.output;
    const roleW = ROLE_WEIGHTS[role] || ROLE_WEIGHTS['特殊'];
    const weights = {};
    Object.keys(pref).forEach(k => { weights[k] = pref[k] * 0.55 + roleW[k] * 0.45; });
    const total = {};
    const level = Math.max(0, Math.min(ENHANCEMENT.max, Number(item.enhancementLevel) || 0));
    const mainMultiplier = 1 + ENHANCEMENT.per * level;
    Object.keys(item.mainStat || {}).forEach(k => {
      const stat = STAT_SCORE_MAP[k], value = Number(item.mainStat[k]) * mainMultiplier;
      if (stat && Number.isFinite(value) && value > 0) total[stat] = (total[stat] || 0) + value;
    });
    (Array.isArray(item.subStats) ? item.subStats : []).forEach(sub => {
      const stat = sub && STAT_SCORE_MAP[sub.stat], value = sub && sub.value != null ? Number(sub.value) : NaN;
      if (stat && Number.isFinite(value) && value > 0 && value <= 100) total[stat] = (total[stat] || 0) + value;
    });
    return Object.keys(total).reduce((sum,k) => sum + total[k] * (weights[k] || 0), 0);
  }

  function maxAssignment(scores) {
    const n = scores.length, m = n ? scores[0].length : 0;
    if (!n) return [];
    const u = Array(n+1).fill(0), v = Array(m+1).fill(0), p = Array(m+1).fill(0), way = Array(m+1).fill(0);
    for (let i=1;i<=n;i++) {
      p[0]=i; let j0=0;
      const minv=Array(m+1).fill(Infinity), used=Array(m+1).fill(false);
      do {
        used[j0]=true;
        const i0=p[j0]; let delta=Infinity, j1=0;
        for(let j=1;j<=m;j++) if(!used[j]) {
          const cur=-scores[i0-1][j-1]-u[i0]-v[j];
          if(cur<minv[j]) { minv[j]=cur; way[j]=j0; }
          if(minv[j]<delta) { delta=minv[j]; j1=j; }
        }
        for(let j=0;j<=m;j++) { if(used[j]) { u[p[j]]+=delta; v[j]-=delta; } else minv[j]-=delta; }
        j0=j1;
      } while(p[j0]!==0);
      do { const j1=way[j0]; p[j0]=p[j1]; j0=j1; } while(j0!==0);
    }
    const assignment=Array(n).fill(-1);
    for(let j=1;j<=m;j++) if(p[j]) assignment[p[j]-1]=j-1;
    return assignment;
  }

  function optimizeTeam(save, characterIds, options) {
    if (!v2Ready(save)) return { ok:false, err:'v2-save-not-ready' };
    const audit=validateOwnership(save);
    if(!audit.ok) return { ok:false, err:'equipment-ownership-corrupt', details:audit.errors };
    const ids=Array.from(new Set((Array.isArray(characterIds)?characterIds:[]).filter(id=>save.owned && Object.prototype.hasOwnProperty.call(save.owned,id))));
    if(!ids.length || ids.length>6) return { ok:false, err:'invalid-team-size' };
    const opts=options&&typeof options==='object'?options:{};
    const preference=PREF_WEIGHTS[opts.preference]?opts.preference:'output';
    const allowTake=opts.allowTakeFromOthers!==false;
    const teamSet=new Set(ids), currentIndex=equippedIndex(save.gear);
    const before=clone(save.gear), next=clone(save), changes=[];
    for(const slot of SLOTS) {
      const candidates=Object.keys(next.gear.items).filter(uid=>next.gear.items[uid]&&next.gear.items[uid].slot===slot.id).sort();
      if(!candidates.length) continue;
      const columns=candidates.concat(ids.map((_,i)=>'__empty_'+slot.id+'_'+i));
      const matrix=ids.map(charId=>{
        const current=(next.gear.equipped[charId]||{})[slot.id];
        const currentItem=current&&next.gear.items[current];
        const role=(DC.charById&&DC.charById[charId]&&DC.charById[charId].role)||'特殊';
        return columns.map(uid=>{
          if(uid.startsWith('__empty_')) return 0;
          const item=next.gear.items[uid], owner=currentIndex[uid]&&currentIndex[uid].charId;
          if(item.locked===true) return uid===current?1e12:-1e12;
          if(currentItem&&currentItem.locked===true) return uid===current?1e12:-1e12;
          if(owner&&!teamSet.has(owner)&&!allowTake&&owner!==charId) return -1e12;
          return scoreItem(item,role,preference)+(uid===current?0.00001:0);
        });
      });
      const assigned=maxAssignment(matrix);
      const chosen=new Set();
      ids.forEach((charId,row)=>{
        const col=assigned[row], uid=col>=0?columns[col]:null;
        if(!uid||uid.startsWith('__empty_')) {
          const current=(next.gear.equipped[charId]||{})[slot.id];
          const item=current&&next.gear.items[current];
          if(current&&!(item&&item.locked===true)) {
            const res=unequip(next,charId,slot.id);
            if(res.ok) { next.gear=res.save; changes.push({characterId:charId,slot:slot.id,from:current,to:null}); }
          }
          return;
        }
        if(chosen.has(uid)) return;
        chosen.add(uid);
        const current=(next.gear.equipped[charId]||{})[slot.id];
        if(uid!==current) {
          const res=equip(next,charId,uid);
          if(res.ok) { next.gear=res.save.gear; changes.push({characterId:charId,slot:slot.id,from:current||null,to:uid}); }
        }
      });
    }
    const result={ok:true,save:next,changes,preference,allowTakeFromOthers:allowTake,beforeGear:before,afterGear:clone(next.gear)};
    return result;
  }
  function optimizeCharacter(save, characterId, options) {
    if(!save||!save.owned||!Object.prototype.hasOwnProperty.call(save.owned,characterId)) return {ok:false,err:'character-not-owned'};
    return optimizeTeam(save,[characterId],options);
  }
  function restoreOptimization(save, beforeGear, expectedAfterGear) {
    if(!v2Ready(save)||!beforeGear||!expectedAfterGear) return {ok:false,err:'invalid-undo'};
    if(JSON.stringify(save.gear)!==JSON.stringify(expectedAfterGear)) return {ok:false,err:'save-changed-since-optimization'};
    const next=clone(save); next.gear=clone(beforeGear);
    const audit=validateOwnership(next);
    if(!audit.ok) return {ok:false,err:'equipment-ownership-corrupt',details:audit.errors};
    return {ok:true,save:next};
  }

  function rollSetId(rng) {
    const ids = Object.keys(SETS);
    const random = typeof rng === 'function' ? Number(rng()) : Math.random();
    const value = Number.isFinite(random) ? Math.max(0, Math.min(0.999999999999, random)) : 0;
    return ids[Math.floor(value * ids.length)];
  }

  function grantLegacyDrop(save, legacyId, definition, count) {
    if (!v2Ready(save)) return { ok: false, err: 'v2-save-not-ready' };
    if (typeof legacyId !== 'string' || !legacyId.trim() || !definition || typeof definition !== 'object') {
      return { ok: false, err: 'invalid-legacy-drop' };
    }
    count = count == null ? 1 : Number(count);
    if (!Number.isInteger(count) || count < 1 || count > 999) return { ok: false, err: 'invalid-drop-count' };
    const slotMap = { w: 'ring', a: 'clothing', x: 'necklace' };
    const rarity = definition.rar;
    if (!Object.prototype.hasOwnProperty.call(RARITY, rarity)) return { ok: false, err: 'invalid-legacy-rarity' };
    const setId = definition.setId == null ? null : definition.setId;
    if (setId !== null && !Object.prototype.hasOwnProperty.call(SETS, setId)) return { ok: false, err: 'invalid-set-id' };
    if (definition.slot !== 'rune' && !slotMap[definition.slot]) return { ok: false, err: 'unmapped-legacy-slot' };
    const stat = definition.stat && typeof definition.stat === 'object' && !Array.isArray(definition.stat) ? definition.stat : {};
    for (const key of Object.keys(stat)) {
      if (!['hp', 'atk', 'def'].includes(key) || !Number.isFinite(Number(stat[key]))) return { ok: false, err: 'invalid-legacy-main-stat' };
    }
    if (Object.keys(save.gear.items).length + count > MAX_ITEMS) return { ok: false, err: 'inventory-full', limit: MAX_ITEMS };
    const next = clone(save);
    let seq = Math.max(1, Number(next.gear.nextUid) | 0);
    const granted = [];
    for (let i = 0; i < count; i++) {
      let uid, ordinal;
      do { ordinal = seq++; uid = 'drop_' + String(ordinal).padStart(8, '0'); }
      while (Object.prototype.hasOwnProperty.call(next.gear.items, uid));
      const slot = definition.slot === 'rune' ? ((ordinal % 2) ? 'earrings' : 'relic') : slotMap[definition.slot];
      const excluded = Object.keys(stat).map(k => ({ hp: 'hpPct', atk: 'atkPct', def: 'defPct' })[k]);
      const subStats = rollSubstats(rarity, uid, excluded);
      next.gear.items[uid] = {
        id: uid, legacyId, name: String(definition.name || legacyId).slice(0, 80),
        slot, rarity, setId, mainStat: clone(stat), subStats,
        locked: false, createdAt: Date.now() + i, source: 'stage-drop'
      };
      granted.push(uid);
    }
    next.gear.nextUid = seq;
    return { ok: true, save: next, uids: granted, count: granted.length };
  }

  function listItems(save, filter) {
    if (!v2Ready(save)) return { ok: false, err: 'v2-save-not-ready' };
    const f = filter && typeof filter === 'object' ? filter : {};
    const equipped = equippedIndex(save.gear);
    const all = Object.keys(save.gear.items).map(uid => ({ uid, item: save.gear.items[uid], equipped: equipped[uid] || null })).filter(x => !!x.item);
    const items = all.filter(entry => {
      const item = entry.item;
      if (f.slot && item.slot !== f.slot) return false;
      if (f.rarity && item.rarity !== f.rarity) return false;
      if (f.setId === 'none' && item.setId) return false;
      if (f.setId && f.setId !== 'none' && item.setId !== f.setId) return false;
      if (f.locked !== undefined && !!item.locked !== !!f.locked) return false;
      if (f.equipped === true && !entry.equipped) return false;
      if (f.equipped === false && entry.equipped) return false;
      return true;
    });
    const score = entry => Object.values(entry.item.mainStat || {}).reduce((n,v)=>n+(Number(v)||0),0) +
      (entry.item.subStats || []).reduce((n,x)=>n+(x&&x.value!=null?(Number(x.value)||0):0),0);
    const sort = f.sort || 'rarity';
    items.sort((a,b) => {
      if (sort === 'newest') return (Number(b.item.createdAt)||0)-(Number(a.item.createdAt)||0) || String(b.uid).localeCompare(String(a.uid));
      if (sort === 'totalStat') return score(b)-score(a) || (RARITY[b.item.rarity]||0)-(RARITY[a.item.rarity]||0);
      return (RARITY[b.item.rarity]||0)-(RARITY[a.item.rarity]||0) || score(b)-score(a);
    });
    return { ok: true, total: items.length, inventoryTotal: all.length, items };
  }

  function compareItems(save, uidA, uidB) {
    if (!v2Ready(save)) return { ok: false, err: 'v2-save-not-ready' };
    const a = save.gear.items[uidA], b = save.gear.items[uidB];
    if (!a || !b) return { ok: false, err: 'item-not-owned' };
    if (a.slot !== b.slot) return { ok: false, err: 'slot-mismatch' };
    function stats(item) {
      const out = {};
      // Main stats scale with enhancement; substats do not. Compare effective values,
      // otherwise a +5 item is displayed as if it still had its unenhanced main stat.
      const level = Math.max(0, Math.min(ENHANCEMENT.max, Number(item.enhancementLevel) || 0));
      const mainMultiplier = 1 + ENHANCEMENT.per * level;
      Object.keys(item.mainStat || {}).sort().forEach(k => {
        const n = Number(item.mainStat[k]) * mainMultiplier;
        if (Number.isFinite(n)) out[k] = n;
      });
      (item.subStats || []).forEach(s => {
        if (s && s.stat && s.value !== null && s.value !== undefined && Number.isFinite(Number(s.value))) {
          out[s.stat] = (out[s.stat] || 0) + Number(s.value);
        }
      });
      return out;
    }
    const sa = stats(a), sb = stats(b), keys = Array.from(new Set(Object.keys(sa).concat(Object.keys(sb)))).sort();
    return { ok: true, slot: a.slot,
      a: { uid: uidA, rarity: a.rarity, enhancementLevel: Math.max(0, Math.min(ENHANCEMENT.max, Number(a.enhancementLevel) || 0)), stats: sa },
      b: { uid: uidB, rarity: b.rarity, enhancementLevel: Math.max(0, Math.min(ENHANCEMENT.max, Number(b.enhancementLevel) || 0)), stats: sb },
      delta: Object.fromEntries(keys.map(k => [k, (sb[k] || 0) - (sa[k] || 0)])) };
  }

  function countEquippedSets(gear, charId) {
    const counts = Object.create(null);
    if (!gear || Number(gear.version) !== VERSION || !gear.items || !gear.equipped) return counts;
    const slots = gear.equipped[charId] || {};
    const seen = Object.create(null);
    Object.keys(slots).forEach(slot => {
      const uid = slots[slot], item = gear.items[uid];
      if (typeof uid !== 'string' || seen[uid]) return;
      if (!item || item.id !== uid || item.slot !== slot || !SLOTS.some(x => x.id === slot)) return;
      if (!Object.prototype.hasOwnProperty.call(SETS, item.setId)) return;
      seen[uid] = true;
      counts[item.setId] = (counts[item.setId] || 0) + 1;
    });
    return counts;
  }

  /* Return threshold definitions plus mode support for the character's currently equipped sets.
   * Effects marked active:false are displayable but must not be applied by combat callers.
   */
  function equippedSetEffects(gear, charId, mode) {
    const counts = countEquippedSets(gear, charId), result = {};
    Object.keys(counts).sort().forEach(setId => {
      result[setId] = {
        pieceCount: counts[setId],
        effects: activeSetEffects(setId, counts[setId], mode)
      };
    });
    return result;
  }

  function statBonus(gear, charId) {
    // Values are ratios: 0.05 means +5%. Percentage substats are converted
    // here once, then consumed by charStats / the battle unit constructors.
    const out = {
      hp: 0, atk: 0, def: 0, speed: 0, critRate: 0, critDamage: 0,
      effectHit: 0, effectResist: 0, energyRegen: 0, healingBonus: 0
    };
    if (!gear || Number(gear.version) !== VERSION || !gear.items || !gear.equipped) return out;
    const slots = gear.equipped[charId] || {};
    Object.keys(slots).forEach(slot => {
      const uid = slots[slot], item = gear.items[uid];
      if (!item || item.id !== uid || item.slot !== slot || !SLOTS.some(x => x.id === slot)) return;
      const stats = item.mainStat || {};
      const level = Math.max(0, Math.min(ENHANCEMENT.max, Number(item.enhancementLevel) || 0));
      const multiplier = 1 + ENHANCEMENT.per * level;
      ['hp', 'atk', 'def'].forEach(key => {
        const value = Number(stats[key]) * multiplier;
        if (Number.isFinite(value) && value > 0 && value <= 100 * multiplier) out[key] += value / 100;
      });
      const subMap = {
        hpPct: 'hp', atkPct: 'atk', defPct: 'def',
        critRate: 'critRate', critDamage: 'critDamage', speed: 'speed',
        effectHit: 'effectHit', effectResist: 'effectResist',
        energyRegen: 'energyRegen', healingBonus: 'healingBonus'
      };
      (Array.isArray(item.subStats) ? item.subStats : []).forEach(sub => {
        const key = sub && subMap[sub.stat];
        const value = sub && sub.value !== null && sub.value !== undefined ? Number(sub.value) : NaN;
        if (key && Number.isFinite(value) && value > 0 && value <= 100) out[key] += value / 100;
      });
    });
    return out;
  }

  // Combat conversion helpers shared by the live battle engine and deterministic tests.
  // Chance is a probability in [0,1]; equipment hit/resist are ratios (0.10 = 10%).
  function resolveEffectChance(baseChance, effectHit, effectResist) {
    const base = baseChance == null ? 1 : Number(baseChance);
    const hit = Number(effectHit) || 0, resist = Number(effectResist) || 0;
    return Math.max(0, Math.min(1, (Number.isFinite(base) ? base : 1) +
      Math.max(0, Math.min(1, hit)) - Math.max(0, Math.min(1, resist))));
  }
  // The fixed 0–100 energy meter treats +100% as the maximum useful regeneration bonus.
  function scaleEnergyGain(amount, energyRegen) {
    const n = Number(amount);
    if (!Number.isFinite(n) || n <= 0) return Number.isFinite(n) ? n : 0;
    const bonus = Number(energyRegen) || 0;
    return n * (1 + Math.max(0, Math.min(1, bonus)));
  }

  function equippedIndex(gear) {
    const out = Object.create(null);
    if (!gear || !gear.equipped) return out;
    Object.keys(gear.equipped).forEach(charId => Object.keys(gear.equipped[charId] || {}).forEach(slot => {
      const uid = gear.equipped[charId][slot];
      if (typeof uid === 'string' && !out[uid]) out[uid] = { charId, slot };
    }));
    return out;
  }

  const API = Object.freeze({
    version: VERSION, SLOTS, RARITY, SUBSTAT_COUNT, SUBSTAT_POOL, SUBSTAT_ROLL_RANGE,
    DROP_RATES, SETS, LEGACY_SLOT_MAP, LEGACY_TYPE_MAP,
    MAX_ITEMS, SALVAGE_WARNING_AT, PREF_WEIGHTS, substatCount, rollSubstats, setSupport, activeSetEffects, countEquippedSets, equippedSetEffects, combatSetBonuses, bonusForCharacter, statBonus, equippedIndex,
    validateOwnership, equip, unequip, setLocked, compareItems, grantItem, grantLegacyDrop, listItems, inventoryStatus, trimInventory,
    scoreItem, optimizeCharacter, optimizeTeam, restoreOptimization, salvageMany,
    rollEquipmentRarity, rollSetId, resolveEffectChance, scaleEnergyGain, ENHANCEMENT, SALVAGE, enhancementCost, enhanceItem, salvageItem, calculateEnhancementRefund, migratePreview, commit, rollback,
    flags: { enabled: false }   // live-game switch: migration is wired into the save loader but stays OFF until release
  });
  DC.EquipV2Draft = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof globalThis !== 'undefined' ? globalThis : window);
