const V = require('../equipment-v2-draft.js');
const assert = require('assert');
const sets = ['moonflower','ember','starmetal','rose','butterfly','whiteTea'];
for (const setId of sets) {
  const save = { eqv:2, owned:{c1:{}}, gear:{version:2,items:{},equipped:{c1:{}}} };
  ['head','necklace','clothing','ring'].forEach((slot,i) => {
    const uid = 'set_' + i;
    save.gear.items[uid] = { id:uid, slot, rarity:'UR', setId, mainStat:{}, subStats:[], locked:false };
    save.gear.equipped.c1[slot] = uid;
  });
  const r = V.combatSetBonuses(save, 'c1', 'auto');
  assert.strictEqual(r.counts[setId], 4, setId + ' count');
  assert.strictEqual(r.active[setId + '4'], true, setId + ' four-piece is wired in auto battle');
}
const twoPiece = {
  eqv:2, owned:{c1:{}},
  gear:{version:2,items:{
    a:{id:'a',slot:'head',setId:'starmetal'}, b:{id:'b',slot:'ring',setId:'starmetal'},
    c:{id:'c',slot:'necklace',setId:'butterfly'}, d:{id:'d',slot:'clothing',setId:'butterfly'}
  },equipped:{c1:{head:'a',ring:'b',necklace:'c',clothing:'d'}}}
};
const unsupported = V.combatSetBonuses(twoPiece, 'c1', 'auto');
assert.strictEqual(unsupported.active.starmetal2, true, 'two-piece energy regeneration is active in auto battle');
assert.strictEqual(unsupported.active.butterfly2, true, 'two-piece effect hit is active in auto battle');
assert.strictEqual(V.combatSetBonuses(twoPiece, 'missing', 'auto').counts.starmetal, undefined);
assert.strictEqual(V.setSupport('auto').starmetal.two.active, true);
assert.strictEqual(V.setSupport('auto').butterfly.two.active, true);
// Corrupt equipped references must not produce set bonuses in combat.
const corruptRefs = {
  eqv: 2, owned: { c1: {} },
  gear: { version: 2, items: {
    wrongId: { id: 'different-id', slot: 'head', setId: 'rose' },
    wrongSlot: { id: 'wrongSlot', slot: 'ring', setId: 'rose' },
    valid: { id: 'valid', slot: 'clothing', setId: 'rose' }
  }, equipped: { c1: { head: 'wrongId', necklace: 'wrongSlot', clothing: 'valid' } } }
};
const safe = V.combatSetBonuses(corruptRefs, 'c1', 'auto');
assert.deepStrictEqual(safe.counts, { rose: 1 });
assert.strictEqual(safe.active.rose2, false);
assert.strictEqual(safe.active.rose4, false);
console.log('equipment set resolver ok');


// Full six-set combat matrix: verify 2-piece and 4-piece thresholds in every
// supported battle mode, not just the auto-battle path.
const modes = ['puzzle', 'chain', 'tap', 'auto'];
const modeExpectations = {
  moonflower: { puzzle:[false,false], chain:[false,false], tap:[false,false], auto:[true,true] },
  ember:      { puzzle:[true,false],  chain:[true,false],  tap:[true,false],  auto:[true,true] },
  starmetal:  { puzzle:[false,false], chain:[false,false], tap:[false,false], auto:[true,true] },
  rose:       { puzzle:[true,false],  chain:[true,false],  tap:[true,false],  auto:[true,true] },
  butterfly:  { puzzle:[false,false], chain:[false,false], tap:[false,false], auto:[true,true] },
  whiteTea:   { puzzle:[true,false],  chain:[true,false],  tap:[true,false],  auto:[true,true] }
};
for (const setId of sets) {
  const twoSave = { eqv:2, owned:{c1:{}}, gear:{version:2,items:{
    a:{id:'a',slot:'head',rarity:'UR',setId}, b:{id:'b',slot:'ring',rarity:'UR',setId}
  },equipped:{c1:{head:'a',ring:'b'}}} };
  const fourSave = { eqv:2, owned:{c1:{}}, gear:{version:2,items:{
    a:{id:'a',slot:'head',rarity:'UR',setId}, b:{id:'b',slot:'ring',rarity:'UR',setId},
    c:{id:'c',slot:'necklace',rarity:'UR',setId}, d:{id:'d',slot:'clothing',rarity:'UR',setId}
  },equipped:{c1:{head:'a',ring:'b',necklace:'c',clothing:'d'}}} };
  for (const mode of modes) {
    const expected = modeExpectations[setId][mode];
    const two = V.combatSetBonuses(twoSave, 'c1', mode);
    const four = V.combatSetBonuses(fourSave, 'c1', mode);
    assert.strictEqual(two.counts[setId], 2, setId + ' ' + mode + ' two-piece count');
    assert.strictEqual(two.active[setId+'2'], expected[0], setId + ' ' + mode + ' two-piece support');
    assert.strictEqual(two.active[setId+'4'], false, setId + ' ' + mode + ' four-piece must not activate at 2');
    assert.strictEqual(four.counts[setId], 4, setId + ' ' + mode + ' four-piece count');
    assert.strictEqual(four.active[setId+'2'], expected[0], setId + ' ' + mode + ' four-piece includes 2-piece support');
    assert.strictEqual(four.active[setId+'4'], expected[1], setId + ' ' + mode + ' four-piece support');
    const support = V.setSupport(mode)[setId];
    assert.strictEqual(support.two.active, expected[0], setId + ' ' + mode + ' support matrix 2');
    assert.strictEqual(support.four.active, expected[1], setId + ' ' + mode + ' support matrix 4');
  }
}
console.log('six-set combat mode matrix ok');

// Four-piece effects are available only in auto battle; other modes remain fail-closed.
for (const setId of sets) {
  for (const mode of modes) {
    const expected = mode === 'auto';
    assert.strictEqual(V.setSupport(mode)[setId].four.active, expected, setId + ' ' + mode + ' four-piece support');
    const effects = V.activeSetEffects(setId, 4, mode);
    assert.strictEqual(effects.find(x => x.threshold === 4).active, expected, setId + ' ' + mode + ' UI/runtime status');
  }
}
console.log('four-piece status guard ok');
