/* Dream Tea Party — Equipment V2 player-facing entry and safe preview.
 * Read-only preview only: this file never commits a save migration or enables the V2 flag.
 */
(function () {
  'use strict';
  const D = globalThis.DC, UI = D && D.UI, G = D && D.Game, EQ = D && D.Equip, V = D && D.EquipV2Draft;
  if (!D || !UI || !G || !EQ || !V) return;
  let selected = null;
  let pendingGearId = null;

  const PREF_KEY = 'dtp_equipment_ui_preferences_v1';
  const DEFAULT_PREFS = { sort:'rarity', rarity:'', setId:'', locked:false, unworn:false, groupBySet:true, preference:'output', allowTakeFromOthers:true };
  function loadPrefs() {
    try {
      const raw = localStorage.getItem(PREF_KEY), parsed = raw ? JSON.parse(raw) : {};
      return Object.assign({}, DEFAULT_PREFS, parsed && typeof parsed === 'object' ? parsed : {});
    } catch (e) { return Object.assign({}, DEFAULT_PREFS); }
  }
  let gearPrefs = loadPrefs();
  let lastOptimization = null;
  function savePrefs() {
    try { localStorage.setItem(PREF_KEY, JSON.stringify(gearPrefs)); } catch (e) { /* storage may be unavailable */ }
  }
  function filterButton(action, key, value, label, active) {
    return '<button type="button" class="eqv2-filter-chip' + (active ? ' on' : '') + '" data-act="' + action + '" data-k="' + esc(key) + '" data-v="' + esc(value) + '">' + label + '</button>';
  }

  const esc = UI.esc || (s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])));
  const slotName = id => (V.SLOTS.find(x => x.id === id) || {}).name || id;
  const rarityLabel = r => ({UR:'UR',SSR:'SSR',SR:'SR',R:'R'}[r] || r || '—');
  const statText = st => {
    if (!st) return '尚未設定數值';
    const names = {hp:'生命',atk:'攻擊',def:'防禦',atkPct:'攻擊%',hpPct:'生命%',defPct:'防禦%',critRate:'暴擊率',critDamage:'暴擊傷害',speed:'速度',effectHit:'效果命中',effectResist:'效果抵抗',energyRegen:'能量回復',healingBonus:'治療加成'};
    const rows = Object.entries(st).filter(x => x[1] != null).map(([k,v]) => (names[k] || k) + ' +' + v + '%');
    return rows.length ? rows.join(' ・ ') : '數值待校準';
  };
  function subStatText(list) {
    if (!Array.isArray(list) || !list.length) return '尚未設定副屬性';
    return list.map(x => {
      const name = SET_STAT_NAMES[x.stat] || ({critDamage:'暴擊傷害',speed:'速度',defPct:'防禦',hpPct:'生命',atkPct:'攻擊'}[x.stat] || x.stat || '未知屬性');
      return name + (x.value == null ? '（待校準）' : ' +' + x.value + '%');
    }).join(' ・ ');
  }
  const SET_STAT_NAMES = { critRate: '暴擊率', dotDamage: '持續傷害', energyRegen: '能量回復', hpPct: '生命', effectHit: '效果命中', healingBonus: '治療加成' };
  const SET_TRIGGER_NAMES = { crit: '暴擊時', dotTick: '持續傷害結算時', ultimate: '施放必殺時', hitTaken: '受到攻擊時', controlSuccess: '控制成功時', healAlly: '治療隊友時' };
  const SET_EFFECT_NAMES = { attackUp: '攻擊提升', bonusDotHit: '追加持續傷害', speedUp: '速度提升', shield: '獲得護盾', teamSpeedUp: '全隊速度提升', targetDamageReduction: '目標受到傷害降低' };
  function setEffectText(effect) {
    if (!effect) return '效果資料待確認';
    if (effect.stat) return (SET_STAT_NAMES[effect.stat] || effect.stat) + ' +' + effect.value + (effect.unit || '%');
    const trigger = SET_TRIGGER_NAMES[effect.trigger] || effect.trigger || '條件觸發';
    const name = SET_EFFECT_NAMES[effect.effect] || effect.effect || '特殊效果';
    const chance = effect.chance != null ? ' ' + effect.chance + '% 機率' : '';
    const value = effect.value != null ? ' +' + effect.value + (effect.basis === 'maxHpPct' ? '% 最大生命' : '%') : '';
    const turns = effect.turns ? '，持續 ' + effect.turns + ' 回合' : '';
    return trigger + '：' + name + chance + value + turns;
  }
  function previewSave() {
    if (G.s.gear && G.s.gear.version >= V.version) return G.s;
    return V.migratePreview(G.s, EQ.ITEMS, EQ.ENH).save;
  }
  function renderGear() {
    const screen = document.getElementById('s-gear');
    if (!screen) return;
    const s = G.s, ids = (s.team || []).filter(id => G.owned(id));
    if (!selected || !ids.includes(selected)) selected = ids[0] || Object.keys(s.owned || {})[0] || null;
    let ps = null, err = '';
    try { ps = previewSave(); } catch (e) { err = e && e.message ? e.message : '預覽暫時無法產生'; }
    const gear = ps && ps.gear, eq = gear && gear.equipped && gear.equipped[selected] || {};
    const items = gear && gear.items || {};
    const v2On = !!(s.gear && s.gear.version >= V.version);
    const equippedIndex = v2On ? V.equippedIndex(s.gear) : {};
    const char = selected && D.charById[selected];
    const tabs = ids.map(id => {
      const c = D.charById[id], on = id === selected, own = G.owned(id) || {};
      const art = D.art && D.art[id], rar = c ? D.rarOf(c) : '';
      const artStyle = art ? 'background-image:url(&quot;' + esc(art.src) + '&quot;);background-position:' + esc(art.pos || 'center') : '';
      const artFallback = art ? '' : '<span class="eqv2-char-fallback">' + esc(String((c && c.name) || id).slice(0, 1)) + '</span>';
      return '<button class="eqv2-char' + (on ? ' on' : '') + '" data-act="gearchar" data-id="' + esc(id) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
        '<span class="eqv2-char-art" style="' + artStyle + '">' + artFallback +
        '<i class="eqv2-char-rarity">' + esc(rar) + '</i>' +
        (on ? '<i class="eqv2-char-current">目前</i>' : '') + '</span>' +
        '<b class="eqv2-char-name">' + esc((c && c.name) || id) + '</b>' +
        '<small class="eqv2-char-level">Lv.' + esc(own.lv || 1) + '</small></button>';
    }).join('');
    const slots = V.SLOTS.map((sl, i) => {
      const uid = eq[sl.id], it = uid && items[uid];
      return '<button type="button" class="eqv2-orbit-slot pos-' + i + (it ? ' has-item r-' + esc(it.rarity) : ' is-empty') + '" data-act="eqv2pick" data-slot="' + esc(sl.id) + '">' +
        '<span class="eqv2-slot-icon">' + esc(sl.icon) + '</span><span class="eqv2-orbit-copy"><b>' + esc(sl.name) + '</b>' +
        (it ? '<strong>' + esc(it.name || it.legacyId || uid) + '</strong><small>' + rarityLabel(it.rarity) + ' ・ ' + esc(statText(it.mainStat)) + '</small>' : '<em>＋ 裝備</em>') +
        '</span><span class="eqv2-slot-mark">' + (it ? '✦' : '＋') + '</span></button>';
    }).join('');
    const artSrc = D.art && D.art[selected] && D.art[selected].src;
    const artPos = D.art && D.art[selected] && D.art[selected].pos || 'center top';
    const inventoryStatus = v2On ? V.inventoryStatus(s) : { count:Object.keys(items).length, limit:V.MAX_ITEMS || 3000, nearLimit:false, full:false };
    const invResult = V.listItems(ps, {
      rarity: gearPrefs.rarity || undefined, setId: gearPrefs.setId || undefined,
      locked: gearPrefs.locked ? true : undefined, equipped: gearPrefs.unworn ? false : undefined,
      sort: gearPrefs.sort
    });
    const invEntries = invResult.ok ? invResult.items : [];
    const inv = invEntries.map(entry => entry.item);
    const setCounts = v2On ? EQ.setCounts(ps, selected) : {};
    const setAcqGuide = v2On
      ? '<div class="eqv2-acq-guide"><b>✦ 套裝取得方式</b>' +
        '<p>🫖 茶會活動：第 5 關首通固定 SR；第 10 關首通為 UR 25%／SR 75%；全通獎勵固定 UR。</p>' +
        '<p>🔁 活動重打勝利：約 50% 機率掉 1 件裝備；掉落稀有度為 UR 2%、SR 12%、R 36%。</p>' +
        '<p>🗼 無盡挑戰塔：每 10 層首通給 SR；每 50 層首通給 UR。需先解鎖挑戰塔。</p>' +
        '<small>每件 V2 掉落裝備會隨機分配到六套之一，不能指定套裝。</small></div>'
      : '<div class="eqv2-acq-guide pending"><b>⚠ 套裝掉落尚未對目前存檔生效</b>' +
        '<p>目前這份存檔尚未完成 V2 裝備資料轉換。活動與挑戰塔的裝備獎勵仍會進入舊裝備庫，不會累積到這六套。</p>' +
        '<small>為保護既有裝備與存檔，V2 轉換目前保持關閉；完成備份、舊存檔驗證與安全轉換後，才會啟用套裝收集掉落。</small></div>';
    const bonus = gear ? V.statBonus(gear, selected) : {};
    const bonusLabels = {hp:'生命加成',atk:'攻擊加成',def:'防禦加成',speed:'速度',critRate:'暴擊率',critDamage:'暴擊傷害',effectHit:'效果命中',effectResist:'效果抵抗',energyRegen:'能量回復',healingBonus:'治療加成'};
    const bonusRows = Object.keys(bonusLabels).filter(key => Number(bonus[key]) > 0).map(key =>
      '<div class="eqv2-effect-stat"><span>' + bonusLabels[key] + '</span><b>+' + (Math.round(Number(bonus[key]) * 1000) / 10).toFixed(1) + '%</b></div>'
    ).join('');
    const equippedCount = Object.values(eq).filter(uid => uid && items[uid]).length;
    const effectSummary = '<section class="eqv2-panel eqv2-effect-panel"><div class="eqv2-section-head"><b>✧ 裝備效果總覽</b><span>' + equippedCount + ' / 6 部位</span></div>' +
      '<div class="eqv2-effect-caption">' + (v2On ? '目前穿戴屬性合計' : '安全轉換預覽・尚未寫入存檔') + '</div>' +
      (bonusRows ? '<div class="eqv2-effect-grid">' + bonusRows + '</div>' : '<div class="eqv2-effect-empty">尚無可顯示的裝備加成。穿戴裝備後，計算結果會列在這裡。</div>') +
      '<small class="eqv2-effect-footnote">' + (v2On ? '數值依目前六個部位的有效裝備資料加總；不同屬性的戰鬥支援範圍以實際戰鬥系統為準。' : '這些數值僅供轉換前檢視，不會改動目前存檔或直接套用到戰鬥。') + '</small></section>';
    const setProgress = '<section class="eqv2-panel eqv2-sets"><div class="eqv2-section-head"><b>套裝收集進度</b><span>' + Object.keys(setCounts).length + ' 種已穿戴</span></div>' +
      '<p class="eqv2-set-note">依目前角色的六個穿戴部位統計；達成件數僅代表門檻條件，不代表效果已套用戰鬥。</p>' + setAcqGuide +
      '<div class="eqv2-set-grid">' + Object.keys(V.SETS).map(id => {
        const set = V.SETS[id], count = setCounts[id] || 0;
        const dots = [0,1,2,3,4,5].map(i => '<i class="' + (i < count ? 'filled' : '') + '"></i>').join('');
        return '<article class="eqv2-set-card"><div class="eqv2-set-title"><b>' + esc(set.name) + '</b><strong>' + count + ' / 6</strong></div>' +
          '<div class="eqv2-set-dots" aria-label="' + count + ' 件已穿戴">' + dots + '</div>' +
          '<small class="' + (count >= 2 ? 'met' : '') + '">2 件門檻：' + esc(setEffectText(set.two)) + (count >= 2 ? ' ・ 件數達成' : '') + '</small>' +
          '<small class="' + (count >= 4 ? 'met' : '') + '">4 件門檻：' + esc(setEffectText(set.four)) + (count >= 4 ? ' ・ 件數達成（實際效果依戰鬥模式）' : '') + '</small></article>';
      }).join('') + '</div></section>';
    const setInventoryCounts = Object.create(null);
    Object.values(items).forEach(it => { if (it && it.setId && V.SETS[it.setId]) setInventoryCounts[it.setId] = (setInventoryCounts[it.setId] || 0) + 1; });
    const inventorySetProgress = '<section class="eqv2-panel eqv2-inventory-progress"><div class="eqv2-section-head"><b>背包套裝收集</b><span>' + Object.values(setInventoryCounts).reduce((a,b)=>a+b,0) + ' 件有套裝</span></div>' +
      '<div class="eqv2-set-grid">' + Object.keys(V.SETS).map(id => {
        const count=setInventoryCounts[id]||0, set=V.SETS[id];
        return '<article class="eqv2-set-card"><div class="eqv2-set-title"><b>' + esc(set.name) + '</b><strong>' + count + ' 件</strong></div>' +
          '<small class="' + (count>=2?'met':'') + '">2 件門檻：' + (count>=2?'已湊齊':'尚缺 ' + (2-count) + ' 件') + '</small>' +
          '<small class="' + (count>=4?'met':'') + '">4 件門檻：' + (count>=4?'已湊齊':'尚缺 ' + (4-count) + ' 件') + '</small></article>';
      }).join('') + '</div></section>';
    const sortControls = '<div class="eqv2-filter-row"><span>排序</span>' +
      filterButton('eqv2filter','sort','rarity','稀有度',gearPrefs.sort==='rarity') +
      filterButton('eqv2filter','sort','newest','最新取得',gearPrefs.sort==='newest') +
      filterButton('eqv2filter','sort','totalStat','總屬性',gearPrefs.sort==='totalStat') + '</div>';
    const rarityControls = '<div class="eqv2-filter-row"><span>稀有度</span>' +
      filterButton('eqv2filter','rarity','','全部',!gearPrefs.rarity) +
      ['UR','SSR','SR','R'].map(x=>filterButton('eqv2filter','rarity',x,x,gearPrefs.rarity===x)).join('') + '</div>';
    const setControls = '<div class="eqv2-filter-row"><span>套裝</span>' +
      filterButton('eqv2filter','setId','','全部',!gearPrefs.setId) +
      Object.keys(V.SETS).map(id=>filterButton('eqv2filter','setId',id,esc(V.SETS[id].name),gearPrefs.setId===id)).join('') +
      filterButton('eqv2filter','setId','none','無套裝',gearPrefs.setId==='none') + '</div>';
    const toggleControls = '<div class="eqv2-filter-row">' +
      filterButton('eqv2filter','locked',gearPrefs.locked?'0':'1','🔒 只看上鎖',gearPrefs.locked) +
      filterButton('eqv2filter','unworn',gearPrefs.unworn?'0':'1','只看閒置',gearPrefs.unworn) +
      filterButton('eqv2filter','groupBySet',gearPrefs.groupBySet?'0':'1','依套裝分組',gearPrefs.groupBySet) +
      filterButton('eqv2filter','clear','1','清除篩選',false) + '</div>';
    const optimizerControls = v2On ? '<section class="eqv2-panel eqv2-optimizer"><div class="eqv2-section-head"><b>✦ 智慧配裝</b><span>依角色定位與偏好估分</span></div>' +
      '<div class="eqv2-filter-row"><span>評分偏好</span>' +
      filterButton('eqv2pref','preference','output','輸出',gearPrefs.preference==='output') +
      filterButton('eqv2pref','preference','survival','生存',gearPrefs.preference==='survival') +
      filterButton('eqv2pref','preference','support','輔助',gearPrefs.preference==='support') + '</div>' +
      '<div class="eqv2-filter-row">' + filterButton('eqv2pref','allowTakeFromOthers',gearPrefs.allowTakeFromOthers?'0':'1','允許從其他角色取裝',gearPrefs.allowTakeFromOthers) + '</div>' +
      '<div class="eqv2-item-actions"><button class="btn gold" data-act="eqv2optimize">最佳化目前角色</button><button class="btn" data-act="eqv2optimizeteam">最佳化整隊</button>' +
      (lastOptimization ? '<button class="btn" data-act="eqv2undo">復原上次最佳化</button>' : '') + '</div>' +
      '<small class="eqv2-set-note">評分是配裝推薦估值，不是實際戰鬥傷害或官方戰力；最佳化不會分解裝備。上鎖裝備不會被移動。</small></section>' : '';
    const salvageControls = v2On ? '<div class="eqv2-filter-row eqv2-salvage-row"><span>批次分解</span>' +
      ['R','SR','UR'].map(r=>'<button type="button" class="eqv2-filter-chip" data-act="eqv2salvage" data-rarity="' + r + '">分解閒置 ' + r + '</button>').join('') + '</div>' : '';
    const warning = v2On && inventoryStatus.nearLimit ? '<div class="eqv2-cap-warning">⚠ 裝備庫已達 ' + inventoryStatus.count + ' / ' + inventoryStatus.limit + ' 件，請整理閒置裝備；鎖定與穿戴中的裝備不會列入批次分解。</div>' : '';
    const trimNotice = s.eqTrimNotice ? '<div class="eqv2-cap-warning">' +
      (s.eqTrimNotice.error ? '⚠ 上鎖與穿戴中的裝備數量已超過容量上限（' + esc(s.eqTrimNotice.protectedCount) + ' / ' + esc(s.eqTrimNotice.limit) + '），系統沒有刪除任何受保護裝備。請先手動整理。' :
        '⚠ 讀取存檔時已依保護優先順序整理超量裝備，保留穿戴中、上鎖及高稀有度裝備；移除 ' + esc(s.eqTrimNotice.removed) + ' 件。') +
      '<button class="btn" data-act="eqv2dismissTrimNotice">知道了</button></div>' : '';
    const renderItem = it => {
      const where=equippedIndex[it.id], owner=where&&D.charById[where.charId];
      const status=where?'已裝備：'+(owner?owner.name:where.charId):'背包';
      const actions=v2On?'<div class="eqv2-item-actions">' +
        '<button class="btn gold" data-act="eqv2equip" data-uid="' + esc(it.id) + '" ' + (it.locked?'disabled':'') + '>' + (it.locked?'已鎖定':'裝備給目前角色') + '</button>' +
        '<button class="btn" data-act="eqv2lock" data-uid="' + esc(it.id) + '" data-locked="' + (it.locked?'0':'1') + '">' + (it.locked?'解除鎖定':'鎖定') + '</button>' +
        (!where&&!it.locked&&V.SALVAGE[it.rarity]?'<button class="btn" data-act="eqv2salvageone" data-uid="' + esc(it.id) + '">分解</button>':'') +
        '</div>':'';
      return '<div class="eqv2-item r-' + esc(it.rarity) + '">' +
        '<span class="eqv2-item-rar">' + rarityLabel(it.rarity) + '</span><b>' + esc(it.name||it.legacyId||it.id) + '</b>' +
        '<small>' + esc(slotName(it.slot)) + ' ・ ' + status + (it.locked?' ・ 已鎖定':'') + '</small>' +
        '<small>' + esc(statText(it.mainStat)) + '</small><small>' + esc(subStatText(it.subStats||[])) + '</small>' + actions + '</div>';
    };
    let inventory = '';
    if (!inv.length) inventory='<div class="eqv2-empty"><span>✧</span><b>沒有符合條件的裝備</b><small>可清除篩選，或取得更多裝備。</small></div>';
    else if (gearPrefs.groupBySet) {
      const groups=Object.create(null);
      inv.forEach(it=>{const id=it.setId&&V.SETS[it.setId]?it.setId:'none';(groups[id]=groups[id]||[]).push(it);});
      const order=Object.keys(V.SETS).concat('none').filter(id=>groups[id]);
      inventory=order.map(id=>'<section class="eqv2-set-group"><div class="eqv2-set-group-head"><b>' + esc(id==='none'?'無套裝':V.SETS[id].name) + '</b><span>' + groups[id].length + ' 件</span></div><div class="eqv2-inventory">' + groups[id].map(renderItem).join('') + '</div></section>').join('');
    } else inventory='<div class="eqv2-inventory">' + inv.map(renderItem).join('') + '</div>';
    const inventorySection = '<section class="eqv2-panel"><div class="eqv2-section-head"><b>裝備收藏</b><span>' + inv.length + ' / ' + inventoryStatus.count + ' 件</span></div>' +
      sortControls + rarityControls + setControls + toggleControls + trimNotice + warning + salvageControls + inventory + '</section>';
    const migrationBanner = v2On ? '' :
      '<section class="eqv2-migration-callout"><div><b>✧ 首次啟用裝備穿戴</b><p>目前舊版裝備資料仍在安全預覽模式，因此穿戴按鈕尚未開放。先檢查轉換內容，確認後系統會備份舊背包、穿戴紀錄與強化等級，再啟用正式穿戴。</p></div><button class="btn gold" data-act="eqv2preview">檢查並啟用</button></section>';
    screen.innerHTML = UI.top('🎒 裝備工坊') + '<div class="scroll eqv2-scroll">' +
      '<section class="eqv2-hero"><div><span class="eqv2-kicker">CHARACTER EQUIPMENT</span><h2>角色裝備</h2><p>選擇角色，配置六個專屬裝備部位。</p></div><span class="eqv2-seal">✧</span></section>' +
      migrationBanner +
      '<section class="eqv2-panel"><div class="eqv2-section-head"><b>選擇角色</b><span>' + ids.length + ' 位出戰角色</span></div><div class="eqv2-char-row">' + (tabs || '<span class="sub">尚無可選角色</span>') + '</div></section>' +
      '<section class="eqv2-panel eqv2-character-panel"><div class="eqv2-section-head"><b>' + (char ? esc(char.name) : '角色') + '・裝備配置</b><span>6 SLOTS</span></div>' +
      '<div class="eqv2-character-stage"><div class="eqv2-character-art" style="' + (artSrc ? 'background-image:url(&quot;' + esc(artSrc) + '&quot;);background-position:' + esc(artPos) : '') + '">' + (!artSrc ? '<span>' + esc((char && char.name || '✧').slice(0,1)) + '</span>' : '') + '</div>' +
      '<div class="eqv2-character-aura"></div><div class="eqv2-orbit-slots">' + slots + '</div></div>' +
      '<div class="eqv2-footnote">點擊角色周圍的裝備部位，即可查看可用裝備與屬性。</div></section>' +
      effectSummary +
      setProgress +
      inventorySetProgress +
      optimizerControls +
      inventorySection +
      '<section class="eqv2-panel eqv2-migration"><div class="eqv2-section-head"><b>裝備資料狀態</b><span class="eqv2-safe">安全預覽</span></div>' +
      '<p>' + (v2On ? '此存檔已經有 V2 裝備資料。' : '目前先以安全預覽呈現裝備資料；正式穿戴功能需待 V2 存檔遷移驗證完成後啟用。') + '</p>' +
      (err ? '<small class="eqv2-error">' + esc(err) + '</small>' : '') +
      '<div class="row"><button class="btn gold" data-act="eqv2preview">查看轉換預覽</button><button class="btn" data-act="eqv2legacy">舊版裝備庫</button></div></section>' +
      '</div>';
  }
  function showGearPicker(slotId) {
    const slot = V.SLOTS.find(x => x.id === slotId);
    if (!slot) return;
    let ps;
    try { ps = previewSave(); } catch (e) { return UI.toast('目前無法讀取裝備清單'); }
    const gear = ps && ps.gear, items = gear && gear.items || {};
    const equipped = V.equippedIndex(gear || {});
    const choices = Object.values(items).filter(it => it && it.slot === slotId)
      .sort((a,b) => (V.RARITY[b.rarity] || 0) - (V.RARITY[a.rarity] || 0));
    pendingGearId = null;
    const cards = choices.length ? choices.map(it => {
      const where = equipped[it.id], owner = where && D.charById[where.charId];
      const state = where ? '穿戴中・' + (owner ? owner.name : where.charId) : '背包可用';
      return '<button type="button" class="eqv2-pick-card r-' + esc(it.rarity || 'R') + '" data-act="eqv2inspect" data-uid="' + esc(it.id) + '" data-slot="' + esc(slotId) + '">' +
        '<span class="eqv2-pick-icon">' + esc(slot.icon) + '</span><i>' + rarityLabel(it.rarity) + '</i><b>' + esc(it.name || it.legacyId || it.id) + '</b>' +
        '<small>' + esc(state) + '</small><small>' + esc(statText(it.mainStat)) + '</small>' +
        (it.locked ? '<em>已鎖定</em>' : '<em>查看詳情 ›</em>') + '</button>';
    }).join('') : '<div class="eqv2-pick-empty"><span>✧</span><b>目前沒有符合此部位的裝備</b><small>取得裝備後會顯示在這裡。</small></div>';
    const pickerOverlay = UI.sheet('<div class="eqv2-picker"><span class="eqv2-kicker">EQUIPMENT ARCHIVE</span><h3>選擇' + esc(slot.name) + '</h3><p>目前角色：' + esc((D.charById[selected] || {}).name || '角色') + '。選擇裝備查看詳細能力。</p>' +
      '<div class="eqv2-picker-grid">' + cards + '</div><div id="eqv2-item-detail" class="eqv2-item-detail"><span>✧</span><b>尚未選擇裝備</b><small>點擊上方裝備卡片查看主屬性與穿戴狀態。</small></div>' +
      '<div class="eqv2-picker-actions"><button class="btn" data-act="closeov">返回</button>' +
      (v2Live() ? '<button class="btn gold" data-act="eqv2confirm" disabled>確認穿戴</button>' : '<button class="btn gold" data-act="eqv2preview">先檢查並啟用穿戴</button>') +
      '</div></div>');
    const pickerSheet = pickerOverlay && pickerOverlay.querySelector('.sheet');
    if (pickerSheet) pickerSheet.classList.add('eqv2-picker-sheet');
  }
  function inspectGearItem(uid) {
    let ps;
    try { ps = previewSave(); } catch (e) { return; }
    const it = ps && ps.gear && ps.gear.items && ps.gear.items[uid];
    if (!it) return;
    pendingGearId = uid;
    const where = V.equippedIndex(ps.gear)[uid], owner = where && D.charById[where.charId];
    const detail = document.getElementById('eqv2-item-detail');
    if (detail) detail.innerHTML = '<span class="eqv2-detail-rarity">' + rarityLabel(it.rarity) + '</span><b>' + esc(it.name || it.legacyId || it.id) + '</b>' +
      '<small>部位：' + esc(slotName(it.slot)) + ' ・ ' + (where ? '目前穿戴：' + esc(owner && owner.name || where.charId) : '尚未穿戴') + '</small>' +
      '<div class="eqv2-detail-stats"><div><small>主屬性</small><strong>' + esc(statText(it.mainStat)) + '</strong></div>' +
      '<div><small>副屬性</small><strong>' + esc(subStatText(it.subStats || it.substats)) + '</strong></div></div>' +
      (it.locked ? '<em>此裝備已鎖定，無法穿戴。</em>' : !v2Live() ? '<em>目前是安全預覽。請先按「檢查並啟用穿戴」，確認備份與轉換內容後即可穿戴。</em>' : '');
    const confirm = document.querySelector('#layer [data-act="eqv2confirm"]');
    if (confirm) confirm.disabled = !!it.locked || !v2Live();
    document.querySelectorAll('#layer .eqv2-pick-card').forEach(card => card.classList.toggle('selected', card.getAttribute('data-uid') === uid));
  }
  function showPreview() {
    let p;
    try { p = V.migratePreview(G.s, EQ.ITEMS, EQ.ENH); }
    catch (e) { UI.toast('目前無法產生裝備預覽'); return; }
    const r = p.report || {}, f = r.refund || {};
    const released = (r.released || []).length;
    const warnings = (r.warnings || []).concat(f.warnings || []);
    const canCommit = !p.alreadyMigrated && warnings.length === 0;
    const warningHtml = warnings.length
      ? '<div class="eqv2-preview-note"><b>目前不能安全轉換：</b><br>' + warnings.map(x => esc(x)).join('<br>') + '</div>'
      : '<p class="eqv2-preview-note">正式轉換會先在存檔內保存舊背包、舊穿戴與強化紀錄備份，再一次寫入 V2。若資料檢查有警告，系統會阻止轉換。</p>';
    const html = '<div class="eqv2-preview"><span class="eqv2-kicker">SAFE MIGRATION PREVIEW</span><h3>裝備轉換預覽</h3>' +
      '<p>這是目前存檔的試算結果；尚未寫入任何資料。</p>' +
      '<div class="eqv2-preview-grid"><div><b>' + (r.created || 0) + '</b><small>預計建立裝備</small></div><div><b>' + (r.equipped || 0) + '</b><small>預計保留穿戴</small></div><div><b>' + released + '</b><small>需解除異常欄位</small></div><div><b>' + (f.gold || 0).toLocaleString() + '</b><small>預計補償金幣</small></div></div>' +
      warningHtml +
      '<div class="row" style="justify-content:center;flex-wrap:wrap"><button class="btn" data-act="closeov">先不要</button>' +
      (canCommit ? '<button class="btn gold" data-act="eqv2migrate">確認轉換並備份</button>' : '') + '</div></div>';
    UI.sheet(html);
  }
  function v2Live() { return !!(G.s.gear && G.s.gear.version >= V.version); }
  function mount() {
    const style = document.createElement('style');
    style.textContent = '.eqv2-page-tabs{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:7px 14px 3px;padding:4px;border:1px solid rgba(214,183,122,.25);border-radius:13px;background:linear-gradient(135deg,rgba(41,27,57,.96),rgba(20,14,31,.96));box-shadow:inset 0 1px rgba(255,255,255,.05)}.eqv2-page-tabs button{min-width:0;padding:10px 7px;border:1px solid transparent;border-radius:9px;color:#bfb1ce;font-size:12px;font-weight:800;letter-spacing:.04em;background:transparent}.eqv2-page-tabs button.on{color:#3c2944;border-color:rgba(255,241,208,.7);background:linear-gradient(180deg,#f4dfb5,#caa568);box-shadow:0 3px 10px rgba(206,171,111,.2)}#s-gear .eqv2-page-tabs{margin-top:7px}#s-gear .eqv2-scroll{padding:12px 14px 30px;box-sizing:border-box}#s-gear .eqv2-hero{display:flex;align-items:center;justify-content:space-between;padding:18px 18px;margin:8px 0 12px;border:1px solid rgba(216,181,112,.34);border-radius:18px;background:radial-gradient(circle at 88% 12%,rgba(161,117,207,.2),transparent 42%),linear-gradient(135deg,rgba(40,24,58,.96),rgba(18,13,29,.98));box-shadow:inset 0 1px rgba(255,255,255,.06),0 10px 28px rgba(0,0,0,.22)}#s-gear .eqv2-kicker{font-size:9px;letter-spacing:.2em;color:#d6b77a}#s-gear .eqv2-hero h2{margin:5px 0;font-size:22px;letter-spacing:.12em;color:#f2dfb4}#s-gear .eqv2-hero p,#s-gear .eqv2-migration p{margin:4px 0 0;color:#bcb0c9;font-size:12px}#s-gear .eqv2-seal{font-size:38px;color:#d9bd82;text-shadow:0 0 18px rgba(221,185,119,.5)}#s-gear .eqv2-panel{margin:10px 0;padding:14px;border:1px solid rgba(190,160,115,.2);border-radius:15px;background:linear-gradient(145deg,rgba(42,30,57,.88),rgba(23,18,34,.96));box-shadow:0 8px 20px rgba(0,0,0,.16)}#s-gear .eqv2-section-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:11px;color:#eee1c5;font-size:13px}#s-gear .eqv2-section-head span{font-size:10px;color:#a99bb9;letter-spacing:.08em}#s-gear .eqv2-char-row{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px;overflow:visible;padding:2px 0 4px}#s-gear .eqv2-char{min-width:0;width:100%;padding:4px 4px 7px;border:1px solid rgba(210,185,139,.3);border-radius:12px;background:linear-gradient(155deg,rgba(74,52,94,.86),rgba(22,15,34,.96));color:#f1e2c8;display:flex;flex-direction:column;align-items:stretch;gap:4px;overflow:hidden;box-shadow:inset 0 1px rgba(255,255,255,.08)}#s-gear .eqv2-char.on{border:2px solid #e8cb91;padding:3px 3px 6px;background:linear-gradient(160deg,rgba(131,91,157,.95),rgba(43,27,59,.98));box-shadow:0 0 0 1px rgba(255,238,198,.25),0 0 13px rgba(224,190,124,.28)}#s-gear .eqv2-char-art{position:relative;display:block;width:100%;aspect-ratio:3/4.15;border-radius:8px;overflow:hidden;background-color:#24182f;background-image:linear-gradient(145deg,#604b70,#21172d);background-size:cover;background-repeat:no-repeat;background-position:center top}#s-gear .eqv2-char-art:after{content:"";position:absolute;inset:45% 0 0;background:linear-gradient(180deg,transparent,rgba(17,10,26,.82));pointer-events:none}#s-gear .eqv2-char-fallback{position:absolute;inset:0;display:grid;place-items:center;color:#e8d3a4;font-size:28px;font-weight:900}#s-gear .eqv2-char-rarity{position:absolute;z-index:2;left:4px;top:4px;padding:2px 4px;border-radius:5px;background:rgba(36,20,47,.88);border:1px solid rgba(236,208,151,.8);color:#ffe2a5;font-size:9px;font-style:normal;font-weight:900}#s-gear .eqv2-char-current{position:absolute;z-index:2;right:3px;top:4px;padding:2px 4px;border-radius:5px;background:#e9cf98;color:#382341;font-size:8px;font-style:normal;font-weight:900}#s-gear .eqv2-char-name{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:clamp(9px,2.5vw,12px);line-height:1.2;text-align:center;color:#fff0d7}#s-gear .eqv2-char-level{display:block;text-align:center;color:#c8b6d4;font-size:9px;line-height:1}#s-gear .eqv2-slots{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}#s-gear .eqv2-slot{min-width:0;display:flex;align-items:center;gap:9px;padding:10px 8px;border:1px solid rgba(190,170,210,.18);border-radius:12px;background:rgba(12,10,20,.48)}#s-gear .eqv2-slot.filled{border-color:rgba(211,179,118,.48)}#s-gear .eqv2-slot-icon{width:34px;height:34px;flex:0 0 34px;display:grid;place-items:center;border-radius:10px;background:rgba(154,119,187,.13);color:#e1c58d;font-size:19px}#s-gear .eqv2-slot-copy{min-width:0;display:flex;flex-direction:column;gap:3px}#s-gear .eqv2-slot-copy b{font-size:11px;color:#c8b8d9}#s-gear .eqv2-slot-copy strong{font-size:12px;color:#f3e5c5;overflow-wrap:anywhere}#s-gear .eqv2-slot-copy small{font-size:9px;line-height:1.4;color:#a99fb5;overflow-wrap:anywhere}#s-gear .eqv2-slot-mark{margin-left:auto;color:#b99c6b}#s-gear .eqv2-footnote{text-align:center;color:#9386a2;font-size:10px;margin-top:10px;letter-spacing:.08em}#s-gear .eqv2-set-note{margin:-3px 0 10px;color:#a99fb5;font-size:10px;line-height:1.5}#s-gear .eqv2-acq-guide{margin:0 0 12px;padding:10px;border:1px solid rgba(216,185,121,.28);border-radius:10px;background:linear-gradient(135deg,rgba(105,75,128,.2),rgba(20,14,30,.55))}#s-gear .eqv2-acq-guide>b{display:block;margin-bottom:6px;color:#e6cb91;font-size:11px}#s-gear .eqv2-acq-guide p{margin:4px 0;color:#c9bdd2;font-size:10px;line-height:1.55}#s-gear .eqv2-acq-guide small{display:block;margin-top:6px;color:#a99fb5;font-size:9px;line-height:1.5}#s-gear .eqv2-acq-guide.pending{border-color:rgba(224,174,116,.48);background:linear-gradient(135deg,rgba(124,82,62,.22),rgba(20,14,30,.6))}#s-gear .eqv2-acq-guide.pending>b{color:#f0c28d}#s-gear .eqv2-set-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}#s-gear .eqv2-set-card{min-width:0;padding:10px;border:1px solid rgba(190,170,210,.2);border-radius:11px;background:rgba(12,10,20,.48);display:flex;flex-direction:column;gap:7px}#s-gear .eqv2-set-title{display:flex;justify-content:space-between;gap:6px;align-items:center}#s-gear .eqv2-set-title b{font-size:11px;color:#f0e2c4}#s-gear .eqv2-set-title strong{font-size:10px;color:#d8b979}#s-gear .eqv2-set-dots{display:flex;gap:4px}#s-gear .eqv2-set-dots i{width:9px;height:5px;border-radius:5px;background:rgba(190,170,210,.2)}#s-gear .eqv2-set-dots i.filled{background:#d8b979;box-shadow:0 0 7px rgba(216,185,121,.35)}#s-gear .eqv2-set-card small{font-size:9px;line-height:1.45;color:#a99fb5}#s-gear .eqv2-set-card small.met{color:#d8c18f}#s-gear .eqv2-inventory{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}#s-gear .eqv2-item{display:flex;flex-direction:column;gap:4px;min-width:0;padding:10px;border:1px solid rgba(190,170,210,.18);border-radius:11px;background:rgba(12,10,20,.5)}#s-gear .eqv2-item b{font-size:12px;color:#f0e2c4}#s-gear .eqv2-item small{font-size:9px;line-height:1.35;color:#a99fb5;overflow-wrap:anywhere}#s-gear .eqv2-item-rar{align-self:flex-start;padding:2px 6px;border-radius:5px;background:rgba(199,168,113,.14);color:#d8b979;font-size:9px}#s-gear .eqv2-item-actions{display:flex;gap:6px;flex-wrap:wrap;margin-top:5px}#s-gear .eqv2-item-actions .btn{padding:6px 8px;font-size:10px;min-height:30px}#s-gear .eqv2-mini{align-self:flex-start;margin-top:4px;padding:4px 8px;border:1px solid rgba(214,183,122,.4);border-radius:7px;background:rgba(100,75,120,.3);color:#e8d6b8;font-size:10px}#s-gear .eqv2-empty{grid-column:1/-1;display:flex;flex-direction:column;align-items:center;gap:7px;padding:22px 10px;color:#c8b9d7;text-align:center}#s-gear .eqv2-empty span{font-size:26px;color:#d7b978}#s-gear .eqv2-empty b{font-size:12px}#s-gear .eqv2-empty small{font-size:10px;color:#9f92ad}#s-gear .eqv2-safe{color:#b9d8bd!important}#s-gear .eqv2-migration .row{gap:8px;margin-top:12px;flex-wrap:wrap}#s-gear .eqv2-error{color:#ffb4a8}#layer .eqv2-preview{padding:6px 2px;color:#e7d9c3}#layer .eqv2-preview h3{margin:7px 0;font-size:18px;letter-spacing:.08em}#layer .eqv2-preview p{font-size:12px;line-height:1.65;color:#b9adca}#layer .eqv2-preview-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:14px 0}#layer .eqv2-preview-grid div{padding:12px;border:1px solid rgba(207,178,123,.24);border-radius:10px;background:rgba(26,19,38,.7);display:flex;flex-direction:column;gap:4px}#layer .eqv2-preview-grid b{font-size:20px;color:#e2c58a}#layer .eqv2-preview-grid small{font-size:10px;color:#b6a9c4}#layer .eqv2-preview-note{padding:10px;border-left:2px solid #c6a66e;background:rgba(177,139,81,.08)}@media(max-width:380px){#s-gear .eqv2-slots,#s-gear .eqv2-inventory,#s-gear .eqv2-set-grid{grid-template-columns:1fr}}';

    style.textContent += '#s-gear .eqv2-slot-empty{width:100%;text-align:left;color:inherit;cursor:pointer;transition:border-color .16s,background .16s}#s-gear .eqv2-slot-empty:active{border-color:#e5c98f;background:rgba(114,82,139,.32)}#s-gear .eqv2-slot-cta{display:inline-flex;margin-top:3px;padding:4px 7px;border:1px solid rgba(216,185,121,.4);border-radius:7px;color:#e6cb91;font-size:10px;background:rgba(116,84,142,.18)}.eqv2-picker{color:#e9dcc6}.eqv2-picker h3{margin:7px 0;font-size:19px;letter-spacing:.08em;color:#f0dfb9}.eqv2-picker>p{margin:0 0 12px;color:#b9adca;font-size:11px}.eqv2-picker-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;max-height:min(58vh,520px);overflow:auto;padding:2px}.eqv2-pick-card{position:relative;display:flex;min-width:0;flex-direction:column;align-items:center;gap:5px;padding:9px 5px;border:1px solid rgba(210,185,139,.3);border-radius:11px;background:linear-gradient(155deg,rgba(74,52,94,.86),rgba(22,15,34,.96));color:#f1e2c8;text-align:center}.eqv2-pick-card:disabled{opacity:.52;filter:saturate(.65)}.eqv2-pick-icon{display:grid;place-items:center;width:38px;height:38px;border-radius:10px;background:rgba(154,119,187,.16);color:#e5c98f;font-size:22px}.eqv2-pick-card>i{font-size:9px;font-style:normal;color:#e5c98f}.eqv2-pick-card>b{width:100%;font-size:10px;line-height:1.35;overflow-wrap:anywhere;color:#fff0d7}.eqv2-pick-card>small{font-size:8px;line-height:1.35;color:#b9adca;overflow-wrap:anywhere}.eqv2-pick-card>em{font-size:8px;font-style:normal;color:#e6cb91}.eqv2-pick-empty{grid-column:1/-1;display:flex;flex-direction:column;align-items:center;gap:7px;padding:24px 8px;text-align:center;color:#c8b9d7}.eqv2-pick-empty>span{font-size:26px;color:#d7b978}.eqv2-pick-empty>b{font-size:12px}.eqv2-pick-empty>small{font-size:10px;color:#9f92ad}@media(max-width:380px){.eqv2-picker-grid{gap:5px}.eqv2-pick-card{padding:7px 3px}}';
    style.textContent += '#s-gear .eqv2-character-stage{position:relative;isolation:isolate;min-height:370px;overflow:hidden;border:1px solid rgba(210,181,124,.24);border-radius:16px;background:radial-gradient(ellipse at 50% 54%,rgba(116,82,145,.3),transparent 48%),linear-gradient(180deg,rgba(15,11,24,.75),rgba(30,20,43,.9))}#s-gear .eqv2-character-art{position:absolute;z-index:1;left:50%;bottom:0;transform:translateX(-50%);width:56%;height:94%;background-size:contain;background-repeat:no-repeat;background-position:center bottom;filter:drop-shadow(0 7px 18px rgba(0,0,0,.42))}#s-gear .eqv2-character-art>span{position:absolute;inset:15% 0 0;display:grid;place-items:center;font-size:84px;color:rgba(229,201,145,.35)}#s-gear .eqv2-character-aura{position:absolute;z-index:0;left:50%;bottom:8%;width:56%;height:48%;transform:translateX(-50%);border-radius:50%;background:radial-gradient(ellipse,rgba(175,132,204,.22),transparent 70%);box-shadow:0 0 30px rgba(176,130,205,.12)}#s-gear .eqv2-orbit-slots{position:absolute;z-index:2;inset:10px;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:repeat(3,minmax(0,1fr));gap:8px;pointer-events:none}#s-gear .eqv2-orbit-slot{pointer-events:auto;display:flex;align-items:center;gap:7px;min-width:0;max-width:46%;padding:8px 7px;border:1px solid rgba(210,185,139,.34);border-radius:12px;background:linear-gradient(145deg,rgba(39,27,53,.94),rgba(13,10,21,.92));color:#f1e2c8;text-align:left;box-shadow:0 5px 15px rgba(0,0,0,.3),inset 0 1px rgba(255,255,255,.06);backdrop-filter:blur(5px)}#s-gear .eqv2-orbit-slot:nth-child(odd){justify-self:start}#s-gear .eqv2-orbit-slot:nth-child(even){justify-self:end}#s-gear .eqv2-orbit-slot.pos-0,#s-gear .eqv2-orbit-slot.pos-1{align-self:start}#s-gear .eqv2-orbit-slot.pos-2,#s-gear .eqv2-orbit-slot.pos-3{align-self:center}#s-gear .eqv2-orbit-slot.pos-4,#s-gear .eqv2-orbit-slot.pos-5{align-self:end}#s-gear .eqv2-orbit-slot.has-item{border-color:rgba(224,190,124,.68);background:linear-gradient(145deg,rgba(77,53,91,.96),rgba(22,15,32,.96))}#s-gear .eqv2-orbit-slot .eqv2-slot-icon{width:30px;height:30px;flex:0 0 30px;font-size:17px}#s-gear .eqv2-orbit-copy{display:flex;min-width:0;flex:1;flex-direction:column;gap:3px}#s-gear .eqv2-orbit-copy b{font-size:10px;color:#d9c9e8}#s-gear .eqv2-orbit-copy strong{font-size:10px;line-height:1.25;color:#ffe6b8;overflow-wrap:anywhere}#s-gear .eqv2-orbit-copy small{font-size:8px;line-height:1.3;color:#bdb0c9;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}#s-gear .eqv2-orbit-copy em{font-size:9px;font-style:normal;color:#e4c58b}#s-gear .eqv2-slot-mark{margin-left:auto;color:#e4c58b;font-size:13px}#layer .eqv2-picker{color:#e9dcc6}#layer .eqv2-picker h3{margin:7px 0;font-size:19px;letter-spacing:.08em;color:#f0dfb9}#layer .eqv2-picker>p{margin:0 0 12px;color:#b9adca;font-size:11px}#layer .eqv2-picker-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;max-height:34vh;overflow:auto;padding:2px}#layer .eqv2-pick-card{display:flex;min-width:0;flex-direction:column;align-items:center;gap:5px;padding:9px 5px;border:1px solid rgba(210,185,139,.3);border-radius:11px;background:linear-gradient(155deg,rgba(74,52,94,.86),rgba(22,15,34,.96));color:#f1e2c8;text-align:center}#layer .eqv2-pick-card.selected{border-color:#f0d39a;box-shadow:0 0 0 1px rgba(240,211,154,.25),0 0 12px rgba(224,190,124,.2)}#layer .eqv2-pick-card>i{font-size:9px;font-style:normal;color:#e5c98f}#layer .eqv2-pick-card>b{font-size:10px;line-height:1.3;overflow-wrap:anywhere}#layer .eqv2-pick-card>small{font-size:8px;line-height:1.3;color:#b9adca;overflow-wrap:anywhere}#layer .eqv2-pick-card>em{font-size:8px;font-style:normal;color:#e6cb91}#layer .eqv2-item-detail{display:flex;flex-direction:column;gap:7px;margin-top:10px;padding:12px;border:1px solid rgba(216,185,121,.28);border-radius:12px;background:linear-gradient(145deg,rgba(45,31,60,.9),rgba(18,13,28,.96));color:#eee1c5}#layer .eqv2-item-detail>span{color:#e5c98f;font-size:10px}#layer .eqv2-item-detail>b{font-size:14px;color:#f3dfb6}#layer .eqv2-item-detail>small{font-size:10px;color:#b9adca}#layer .eqv2-detail-stats{display:grid;grid-template-columns:1fr 1fr;gap:8px}#layer .eqv2-detail-stats>div{display:flex;flex-direction:column;gap:4px;padding:8px;border-radius:8px;background:rgba(8,7,14,.36)}#layer .eqv2-detail-stats small{font-size:9px;color:#b9adca}#layer .eqv2-detail-stats strong{font-size:10px;line-height:1.4;color:#e8d5ac;overflow-wrap:anywhere}#layer .eqv2-item-detail>em{font-size:9px;color:#e5bd91;font-style:normal}#layer .eqv2-picker-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:12px}#layer .eqv2-picker-actions button:disabled{opacity:.42}@media(max-width:390px){#s-gear .eqv2-character-stage{min-height:340px}#s-gear .eqv2-character-art{width:60%;height:90%}#s-gear .eqv2-orbit-slots{inset:7px;gap:6px}#s-gear .eqv2-orbit-slot{max-width:48%;padding:7px 5px;gap:5px}#s-gear .eqv2-orbit-slot .eqv2-slot-icon{width:25px;height:25px;flex-basis:25px;font-size:15px}#s-gear .eqv2-orbit-copy b{font-size:9px}#s-gear .eqv2-orbit-copy strong{font-size:9px}#layer .eqv2-picker-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}';
    style.textContent += '#layer .eqv2-picker-sheet{max-height:100%!important;min-height:0!important;display:flex;flex-direction:column;overflow-y:auto!important;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;scroll-padding-bottom:20px}#layer .eqv2-picker-grid{max-height:none!important;overflow:visible!important;flex:0 0 auto;padding-bottom:6px}#layer .eqv2-item-detail{flex:0 0 auto}#layer .eqv2-picker-actions{position:sticky;bottom:-1px;z-index:5;flex:0 0 auto;padding:10px 0 calc(4px + env(safe-area-inset-bottom,0px));margin-top:10px;background:linear-gradient(180deg,rgba(35,23,49,0),rgba(35,23,49,.97) 28%);backdrop-filter:blur(8px)}#layer .eqv2-picker-actions button{min-height:42px}';
    style.textContent += '#s-gear .eqv2-migration-callout{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:10px 0;padding:13px;border:1px solid rgba(235,195,125,.58);border-radius:14px;background:linear-gradient(135deg,rgba(104,69,126,.9),rgba(34,21,49,.98));box-shadow:0 7px 18px rgba(0,0,0,.22),inset 0 1px rgba(255,255,255,.08)}#s-gear .eqv2-migration-callout>div{min-width:0;flex:1}#s-gear .eqv2-migration-callout b{color:#f3d99f;font-size:12px}#s-gear .eqv2-migration-callout p{margin:5px 0 0;color:#d5c8df;font-size:10px;line-height:1.55}#s-gear .eqv2-migration-callout button{flex:0 0 auto;min-height:38px;padding:8px 12px;font-size:10px}@media(max-width:390px){#s-gear .eqv2-migration-callout{align-items:stretch;flex-direction:column}#s-gear .eqv2-migration-callout button{width:100%}}';
    style.textContent += '.eqv2-filter-row{display:flex;flex-wrap:wrap;align-items:center;gap:5px;margin:7px 0}.eqv2-filter-row>span{font-size:9px;color:#b9adca;min-width:40px}.eqv2-filter-chip{padding:6px 8px;border:1px solid rgba(210,185,139,.24);border-radius:8px;background:rgba(15,11,24,.55);color:#c9bdd2;font-size:9px}.eqv2-filter-chip.on{border-color:rgba(229,201,143,.8);background:rgba(111,79,133,.45);color:#f5dca8}.eqv2-set-group{margin-top:10px}.eqv2-set-group-head{display:flex;justify-content:space-between;padding:7px 3px;color:#e7d4a8;font-size:11px}.eqv2-set-group-head span{color:#a99fb5}.eqv2-cap-warning{margin:8px 0;padding:9px;border:1px solid rgba(230,154,103,.45);border-radius:9px;background:rgba(125,66,47,.18);color:#f2c29a;font-size:10px;line-height:1.5}.eqv2-salvage-row{padding-top:5px;border-top:1px solid rgba(190,170,210,.12)}.eqv2-optimizer .eqv2-item-actions{margin-top:8px}.eqv2-optimizer .eqv2-item-actions .btn{flex:1;min-width:0}.eqv2-inventory-progress .eqv2-set-grid{grid-template-columns:repeat(2,minmax(0,1fr))}@media(max-width:380px){.eqv2-inventory-progress .eqv2-set-grid{grid-template-columns:1fr}.eqv2-filter-row>span{min-width:34px}}';
    document.head.appendChild(style);
  
    const screens = document.getElementById('screens'), nav = document.getElementById('nav');
    if (screens && !document.getElementById('s-gear')) {
      const section = document.createElement('section');
      section.className = 'screen has-nav'; section.id = 's-gear'; screens.appendChild(section);
    }
    // Gear is now a sub-page of Team, not a bottom navigation destination.
    const oldGearNav = nav && nav.querySelector('[data-to="gear"]');
    if (oldGearNav) oldGearNav.remove();
    const pageTabs = active => '<div class="eqv2-page-tabs" role="tablist" aria-label="編隊分頁">' +
      '<button type="button" role="tab" aria-selected="' + (active === 'team') + '" class="' + (active === 'team' ? 'on' : '') + '" data-act="eqv2pagetab" data-page="team">👥 角色編隊</button>' +
      '<button type="button" role="tab" aria-selected="' + (active === 'gear') + '" class="' + (active === 'gear' ? 'on' : '') + '" data-act="eqv2pagetab" data-page="gear">✦ 裝備管理</button></div>';
    const originalTeamRender = UI.RENDER.team;
    if (typeof originalTeamRender === 'function') UI.RENDER.team = function () {
      originalTeamRender();
      const root = document.getElementById('s-team'), top = root && root.querySelector('.topbar');
      if (top) top.insertAdjacentHTML('afterend', pageTabs('team'));
    };
    const originalGearRender = renderGear;
    UI.RENDER.gear = function () {
      originalGearRender();
      const root = document.getElementById('s-gear'), top = root && root.querySelector('.topbar');
      if (top) top.insertAdjacentHTML('afterend', pageTabs('gear'));
    };
    UI.ACT.eqv2pagetab = d => UI.go(d.page === 'gear' ? 'gear' : 'team');
    UI.ACT.gearchar = (d) => { selected = d.id; UI.go('gear', true); };
    UI.ACT.eqv2preview = showPreview;
    UI.ACT.eqv2migrate = () => {
      if (v2Live()) return UI.toast('這份存檔已經是 V2，無需重複轉換');
      UI.dialog('確認轉換裝備存檔？', '系統會先檢查資料，並在同一份存檔內備份舊背包、穿戴紀錄與強化等級。轉換後裝備將改由 V2 管理；若檢查失敗，原存檔不會被修改。', [
        { t: '取消' },
        { t: '確認轉換', cls: 'danger', fn: () => {
          const result = V.commit(G.s, EQ.ITEMS, EQ.ENH);
          if (!result.ok) {
            const messages = {
              'invalid-gold-balance':'金幣資料異常，已阻止轉換。',
              'refund-exceeds-gold-cap':'補償金幣超過存檔上限，已阻止轉換。',
              'inconsistent-migration-markers':'存檔轉換標記不一致，需要先檢查存檔。',
              'invalid-save':'存檔結構不完整，已阻止轉換。',
              'inventory-exceeds-cap':'裝備數量超過安全上限，請先整理舊裝備再轉換。'
            };
            return UI.toast(messages[result.err] || ('轉換失敗：' + result.err));
          }
          G.save();
          const layer = document.getElementById('layer'); if (layer) layer.classList.remove('on');
          pendingGearId = null;
          renderGear();
          UI.updateRes && UI.updateRes();
          UI.toast('裝備資料已安全轉換，舊資料備份已保留');
        } }
      ]);
    };
    UI.ACT.eqv2pick = d => showGearPicker(d.slot);
    UI.ACT.eqv2inspect = d => inspectGearItem(d.uid);
    UI.ACT.eqv2confirm = () => {
      if (!pendingGearId || !v2Live()) return UI.toast('目前僅供安全預覽，尚未啟用正式遷移');
      const r = V.equip(G.s, selected, pendingGearId);
      if (!r.ok) return UI.toast('裝備失敗：' + r.err);
      G.s.gear = r.save.gear; G.save();
      const layer = document.getElementById('layer'); if (layer) layer.classList.remove('on');
      pendingGearId = null; renderGear(); UI.toast('已為目前角色穿戴裝備');
    };
    UI.ACT.eqv2pickitem = d => {
      if (!v2Live()) return UI.toast('目前僅供安全預覽，尚未啟用正式遷移');
      const r = V.equip(G.s, selected, d.uid);
      if (!r.ok) return UI.toast('裝備失敗：' + r.err);
      G.s.gear = r.save.gear;
      G.save();
      const layer = document.getElementById('layer');
      if (layer) layer.classList.remove('on');
      renderGear();
      UI.toast('已為目前角色穿戴裝備');
    };

    UI.ACT.eqv2equip = d => {
      if (!v2Live()) return UI.toast('目前僅供安全預覽，尚未啟用正式遷移');
      const r = V.equip(G.s, selected, d.uid);
      if (!r.ok) return UI.toast('裝備失敗：' + r.err);
      G.s.gear = r.save.gear;
      G.save(); renderGear(); UI.toast('已更新裝備');
    };
    UI.ACT.eqv2unequip = d => {
      if (!v2Live()) return UI.toast('目前僅供安全預覽');
      const r = V.unequip(G.s, selected, d.slot);
      if (!r.ok) return UI.toast('卸下失敗：' + r.err);
      G.s.gear = r.save.gear;
      G.save(); renderGear(); UI.toast('已卸下裝備');
    };
    UI.ACT.eqv2lock = d => {
      if (!v2Live()) return UI.toast('目前僅供安全預覽');
      const r = V.setLocked(G.s, d.uid, d.locked === '1');
      if (!r.ok) return UI.toast('操作失敗：' + r.err);
      G.s.gear = r.save.gear;
      G.save(); renderGear(); UI.toast(r.locked ? '已鎖定裝備' : '已解除鎖定');
    };

    UI.ACT.eqv2dismissTrimNotice = () => { delete G.s.eqTrimNotice; G.save(); renderGear(); };
    UI.ACT.eqv2filter = d => {
      const key=d.k, value=d.v;
      if(key==='clear') gearPrefs=Object.assign({},DEFAULT_PREFS);
      else if(key==='sort') gearPrefs.sort=['rarity','newest','totalStat'].includes(value)?value:'rarity';
      else if(key==='rarity'||key==='setId') gearPrefs[key]=value;
      else if(key==='locked'||key==='unworn'||key==='groupBySet') gearPrefs[key]=value==='1';
      savePrefs(); renderGear();
    };
    UI.ACT.eqv2pref = d => {
      if(d.k==='preference') gearPrefs.preference=['output','survival','support'].includes(d.v)?d.v:'output';
      if(d.k==='allowTakeFromOthers') gearPrefs.allowTakeFromOthers=d.v==='1';
      savePrefs(); renderGear();
    };
    function applyOptimization(result,label) {
      if(!result.ok) return UI.toast('最佳化失敗：'+result.err);
      if(!result.changes.length) return UI.toast('目前配置已是最佳化結果，沒有需要調整的部位');
      lastOptimization={beforeGear:result.beforeGear,afterGear:result.afterGear};
      G.s.gear=result.save.gear; G.save(); renderGear();
      UI.toast(label+'完成，已調整 '+result.changes.length+' 個部位；可按「復原上次最佳化」');
    }
    UI.ACT.eqv2optimize = () => {
      if(!v2Live()) return UI.toast('目前僅供安全預覽');
      const r=V.optimizeCharacter(G.s,selected,{preference:gearPrefs.preference,allowTakeFromOthers:gearPrefs.allowTakeFromOthers});
      applyOptimization(r,'目前角色配裝');
    };
    UI.ACT.eqv2optimizeteam = () => {
      if(!v2Live()) return UI.toast('目前僅供安全預覽');
      const ids=(G.s.team||[]).filter(id=>G.owned(id));
      const r=V.optimizeTeam(G.s,ids,{preference:gearPrefs.preference,allowTakeFromOthers:gearPrefs.allowTakeFromOthers});
      applyOptimization(r,'整隊配裝');
    };
    UI.ACT.eqv2undo = () => {
      if(!lastOptimization) return UI.toast('沒有可復原的最佳化紀錄');
      const r=V.restoreOptimization(G.s,lastOptimization.beforeGear,lastOptimization.afterGear);
      if(!r.ok) { lastOptimization=null; renderGear(); return UI.toast('無法復原：最佳化後裝備已再次變更'); }
      G.s.gear=r.save.gear; G.save(); lastOptimization=null; renderGear();
      UI.toast('已復原最佳化前的整套穿戴紀錄');
    };
    UI.ACT.eqv2salvage = d => {
      if(!v2Live()) return UI.toast('目前僅供安全預覽');
      const rarity=d.rarity, eligible=V.listItems(G.s,{rarity,locked:false,equipped:false});
      const count=eligible.ok?eligible.items.filter(x=>V.SALVAGE[x.item.rarity]).length:0;
      if(!count) return UI.toast('沒有可分解的閒置 '+rarity+' 裝備');
      UI.dialog('批次分解 '+rarity+' 裝備？','將分解 '+count+' 件未上鎖、未穿戴裝備；穿戴中或鎖定的裝備會保留。',[
        {t:'取消'},{t:'確認分解',cls:'danger',fn:()=>{
          const result=V.salvageMany(G.s,{rarity});
          if(!result.ok) return UI.toast('分解失敗：'+result.err);
          G.s.gear=result.save.gear; G.s.gold=result.save.gold; G.s.leaf=result.save.leaf; G.save();
          UI.updateRes&&UI.updateRes(); renderGear();
          UI.toast('已分解 '+result.count+' 件，回收 '+(result.gold?'🪙 '+result.gold+' ':'')+(result.leaf?'🍃 '+result.leaf:''));
        }}
      ]);
    };
    UI.ACT.eqv2salvageone = d => {
      if(!v2Live()) return UI.toast('目前僅供安全預覽');
      const item=G.s.gear.items[d.uid]; if(!item) return UI.toast('找不到裝備');
      UI.dialog('確認分解裝備？',item.name+' 將永久消失。已鎖定或穿戴中的裝備不可分解。',[
        {t:'取消'},{t:'確認分解',cls:'danger',fn:()=>{
          const result=V.salvageItem(G.s,d.uid);
          if(!result.ok) return UI.toast('分解失敗：'+result.err);
          G.s.gear=result.save.gear; G.s.gold=result.save.gold; G.s.leaf=result.save.leaf; G.save();
          UI.updateRes&&UI.updateRes(); renderGear(); UI.toast('已分解裝備');
        }}
      ]);
    };
    UI.ACT.eqv2legacy = () => UI.sheet(UI.bagHTML());
    if (UI.updateBadges) UI.updateBadges();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
})();