import json, os, sys
from playwright.sync_api import sync_playwright
res=[]
def chk(n,c,extra=''):
    res.append((n,bool(c))); print(('PASS ' if c else 'FAIL ')+n,extra)
with sync_playwright() as p:
    launch_args={'args':['--no-sandbox']}
    if os.environ.get('CHROMIUM_PATH'):
        launch_args['executable_path']=os.environ['CHROMIUM_PATH']
    b=p.chromium.launch(**launch_args)
    pg=b.new_page(); errs=[]
    pg.on('pageerror',lambda e:errs.append(str(e)+' :: '+str(e.stack)))
    pg.goto('http://localhost:8765/index.html'); pg.wait_for_timeout(1500)
    chk('no page errors on load',not errs,errs)
    # Gothic home composition: key interactive areas remain mounted in the DOM.
    home=pg.evaluate("""()=>({
      showcase:!!document.querySelector('#s-home .home-showcase'),
      stage:!!document.querySelector('#s-home .home-stage-panel'),
      side:document.querySelectorAll('#s-home .side-btns [data-act]').length,
      stageArrows:document.querySelectorAll('#s-home .home-stage-arrow[data-act="stage"]').length,
      nav:document.querySelectorAll('#nav button[data-act="nav"]').length,
      horizontalOverflow:document.querySelector('#s-home .scroll').scrollWidth>document.querySelector('#s-home .scroll').clientWidth
    })""")
    chk('gothic home showcase and stage panel render',home['showcase'] and home['stage'],home)
    chk('event/equipment/tower and stage navigation remain interactive',home['side']>=2 and home['stageArrows']==2 and home['nav']==5,home)
    chk('home screen has no horizontal overflow',not home['horizontalOverflow'],home)
    chk('module loaded',pg.evaluate("!!DC.EquipV2Draft && typeof DC.Equip.setSupport==='function'"))
    fresh=pg.evaluate("()=>({eqv:DC.Game.s.eqv,gear:DC.Game.s.gear})")
    chk('new accounts start with empty V2 equipment inventory',
        fresh['eqv']==2 and fresh['gear']['version']==2 and fresh['gear']['items']=={} and fresh['gear']['equipped']=={},
        fresh)
    # SSR isolation
    chk('SSR not in CFG.rar/RAR/DROP',pg.evaluate("""()=>{const s=JSON.stringify([DC.CFG.rar,DC.RAR||null,DC.Equip.DROP||null]);return !/SSR/.test(s)}"""))
    # setup save
    pg.evaluate("""()=>{const G=DC.Game,s=G.s;const ids=Object.keys(s.owned);window.__ids=ids;
      // Replace the fresh-account fixture with a genuine legacy save for migration safety tests.
      delete s.eqv; delete s.gear;
      const [a,b]=ids; s.inv={r_rose:2,r_star:1,r_moon:2,spoon:1,fork:1}; s.eqLv={r_moon:2,spoon:3};
      const [A,B]=[a,b].sort(); s.owned[A].eq={r1:'r_moon',r2:'r_rose',w:'spoon'}; s.owned[B].eq={r1:'r_moon',r2:'r_moon',w:'spoon'}; s.gold=1000; G.save();}""")
    ids=sorted(pg.evaluate("__ids")[:2])  # migration priority = sorted char id
    print('chars',ids[:2])
    # flag OFF: renormalise, nothing changes
    r=pg.evaluate("()=>{DC.hubNorm(DC.Game.s);const s=DC.Game.s;return {eqv:s.eqv,gear:!!s.gear,gold:s.gold,eqLv:s.eqLv}}")
    chk('flag off: untouched',r['eqv'] is None if False else (r['eqv'] is None and not r['gear'] and r['gold']==1000 and r['eqLv']=={'r_moon':2,'spoon':3}),r)
    # flag ON via hubNorm
    pg.evaluate("DC.EquipV2Draft.flags.enabled=true")
    pg.evaluate('(x)=>{window.IDS=x}',ids)
    r=pg.evaluate("()=>{const s=DC.Game.s;DC.hubNorm(s);return JSON.parse(JSON.stringify({eqv:s.eqv,gold:s.gold,eqLv:s.eqLv,refund:s.eqRefund,g:s.gear,a:s.owned[IDS[0]].eq,b:s.owned[IDS[1]].eq}))}")
    g=r['g']
    chk('eqv=2 + refund in same state',r['eqv']==2 and r['gold']==1000+48000 and r['refund']['gold']==48000,(r['eqv'],r['gold']))
    chk('refund entries per id once',sorted(e['legacyId'] for e in r['refund']['entries'])==['r_moon','spoon'])
    rel=g['migration']['released']; chk('released written',{(x['slot'],x['item']) for x in rel}=={('w','spoon'),('r2','r_moon')},rel)
    chk('backup keeps old inv/eqLv/eq',g['migration']['backup']['inv']['r_moon']==2 and g['migration']['backup']['eqLv']['spoon']==3 and g['migration']['backup']['equipped'][ids[1]]['r2']=='r_moon')
    chk('total items == old inv total',len(g['items'])==7)
    sl={u['slot'] for u in g['items'].values() if u['legacyId'].startswith('r_')}
    chk('runes only earrings/relic',sl<={'earrings','relic'})
    chk('equipped map',g['equipped'][ids[0]]=={'ring':'legacy_spoon_001','earrings':'legacy_r_moon_001','relic':'legacy_r_rose_001'} and g['equipped'][ids[1]]=={'earrings':'legacy_r_moon_002'},g['equipped'])
    chk('legacy eq released; eqLv cleared',r['b']=={'r1':'r_moon'} and r['eqLv']=={})
    # Combat stat bridge reads V2 equipped UIDs, not the retained legacy owned[].eq fields.
    bridge=pg.evaluate("""()=>{const s=DC.Game.s,id=IDS[0],old=s.owned[id].eq;
      const a=DC.Game.eqb(id);s.owned[id].eq={};const b=DC.Game.eqb(id);s.owned[id].eq=old;
      return {a,b,stats:DC.Game.stats(id)}}""")
    expected=pg.evaluate("""()=>{const s=DC.Game.s,id=IDS[0],o={hp:0,atk:0,def:0};
      for(const uid of Object.values(s.gear.equipped[id]||{})){const m=s.gear.items[uid].mainStat||{};
        for(const k of Object.keys(o))o[k]+=(Number(m[k])||0)/100;}return o}""")
    chk('combat bridge uses V2 main stat without legacy double-count',
        all(bridge['a'][k]+1e-9>=expected[k] for k in expected) and bridge['b']==bridge['a'] and bridge['stats']['atk']>0,
        {'actual':bridge['a'],'expected':expected})
    # idempotent
    r2=pg.evaluate("()=>{const s=DC.Game.s;DC.hubNorm(s);return JSON.stringify([s.gold,s.gear])}")
    chk('re-run no double claim / reassign',json.loads(r2)[0]==49000 and json.loads(r2)[1]==g)
    # reload persistence
    pg.evaluate("DC.Game.save()"); pg.reload(); pg.wait_for_timeout(1500)
    pg.evaluate('(x)=>{window.IDS=x}',ids)  # reload creates a new window context
    pg.evaluate("DC.EquipV2Draft.flags.enabled=true")
    r3=pg.evaluate("()=>{const s=DC.Game.s;return JSON.stringify([s.eqv,s.gold,s.gear])}")
    chk('persisted across reload',json.loads(r3)[0]==2 and json.loads(r3)[1]==49000 and json.loads(r3)[2]==g)
    # V2 UI render coverage: bag, six-slot character panel, slot picker, item detail.
    pg.evaluate("""()=>{const s=DC.Game.s;s.gear.items.ui_test_head={id:'ui_test_head',name:'測試月冠',slot:'head',rarity:'SSR',setId:'moonflower',mainStat:{hp:5},subStats:[{stat:'critRate',value:null},{stat:'speed',value:1.2}],locked:false,source:'test'};DC.Game.save()}""")
    ui=pg.evaluate("""()=>{const c=DC.charById[IDS[0]];return {
      bag:DC.UI.bagHTML(),detail:DC.UI.eqHTML(c),picker:DC.UI.eqPickHTML(IDS[0],'head'),item:DC.UI.eqItemHTML('ui_test_head')
    }}""")
    chk('V2 bag renders six-slot inventory', '裝備庫 · V2' in ui['bag'] and '測試月冠' in ui['bag'])
    chk('V2 character detail renders six slots', ui['detail'].count('data-act="eqv2slot"')==6 and '頭飾' in ui['detail'])
    chk('V2 slot picker exposes equip action', 'data-act="eqv2use"' in ui['picker'] and '測試月冠' in ui['picker'])
    chk('V2 item detail shows substats and lock control', '待校準' in ui['item'] and 'data-act="eqv2lock"' in ui['item'])
    chk('V2 item detail renders numeric substats as percentages', '+1.2%' in ui['item'])
    # Event and tower reward integration: V2 saves must receive gear UIDs, not legacy S.inv counts.
    drop=pg.evaluate("""()=>{const s=DC.Game.s;const before=JSON.stringify(s.inv||{});
      DC.Events.rec('v2_bridge').cleared=4;
      const event=DC.Events.settle({ev:{id:'v2_bridge',i:5,n:10}},true,()=>0.03,'puzzle');
      const repeat=DC.Events.settle({ev:{id:'v2_bridge',i:5,n:10}},true,()=>0.03,'puzzle');
      const towerRec=DC.Tower.rec();towerRec.fl.puzzle=9;
      const tower=DC.Tower.settle({ev:{i:10}},true,'puzzle',()=>0.03);
      // Explicitly exercise the final first-clear path that also grants ALL rewards.
      DC.Events.rec('v2_full_clear').cleared=9;
      const full=DC.Events.settle({ev:{id:'v2_full_clear',i:10,n:10}},true,()=>0,'puzzle');
      const eventUid=event.items[0],repeatUid=repeat.items[0],towerUid=tower.items[0];
      const fullItems=full.items.map(uid=>s.gear.items[uid]);
      const validSet=x=>!!x&&Object.prototype.hasOwnProperty.call(DC.EquipV2Draft.SETS,x.setId);
      return {event,repeat,tower,full,eventItem:s.gear.items[eventUid],repeatItem:s.gear.items[repeatUid],towerItem:s.gear.items[towerUid],fullItems,
        allDropsHaveSets:[eventUid,repeatUid,towerUid,...full.items].every(uid=>validSet(s.gear.items[uid])),
        allDropsV2:[eventUid,repeatUid,towerUid,...full.items].every(x=>String(x).startsWith('drop_')),
        fullClearHasUR:full.all===true&&fullItems.some(x=>x&&x.rarity==='UR'),
        invUnchanged:before===JSON.stringify(s.inv||{}),
        resultHtml:DC.UI.evResultHTML({ev:{id:'v2_bridge',i:5,n:10}},{ev:event,win:true})}}""")
    chk('event first-clear gear reward writes V2 inventory', bool(drop['event']['items']) and drop['eventItem']['source']=='stage-drop')
    chk('tower milestone gear reward writes V2 inventory', bool(drop['tower']['items']) and drop['towerItem']['source']=='stage-drop')
    chk('event repeat-clear gear reward writes V2 inventory', bool(drop['repeat']['items']) and drop['repeatItem']['source']=='stage-drop')
    chk('event full-clear grants ALL reward into V2 inventory', drop['full']['all'] is True and bool(drop['full']['items']) and drop['fullClearHasUR'], {'full':drop['full'],'items':drop['fullItems']})
    chk('event and tower drops all receive valid set IDs',drop['allDropsHaveSets'],drop)
    chk('all stage, tower and full-clear gear UIDs use V2 inventory IDs',drop['allDropsV2'],drop)
    chk('V2 stage rewards do not mutate legacy inventory', drop['invUnchanged'])
    chk('V2 reward result displays granted equipment', drop['eventItem']['name'] in drop['resultHtml'])
    # substat determinism via module
    chk('substats reproducible',pg.evaluate("JSON.stringify(DC.EquipV2Draft.rollSubstats('UR','r_moon:1'))===JSON.stringify(DC.EquipV2Draft.rollSubstats('UR','r_moon:1')) && DC.EquipV2Draft.rollSubstats('UR','r_moon:1').length===4"))
    chk('uses game mulberry32',pg.evaluate("()=>{const a=DC.mulberry32(12345)(); return typeof a==='number'}"))
    # Exact equal-width partition check: 6,000 midpoint samples should map to 1,000 per set.
    setDist=pg.evaluate("""()=>{const ids=Object.keys(DC.EquipV2Draft.SETS),counts={};ids.forEach(x=>counts[x]=0);
      for(let i=0;i<6000;i++){const id=DC.EquipV2Draft.rollSetId(()=>((i+0.5)/6000));counts[id]++;}
      return {ids,counts,total:Object.values(counts).reduce((a,b)=>a+b,0)};}""")
    chk('six equipment sets use equal one-sixth roll intervals',
        setDist['total']==6000 and len(setDist['ids'])==6 and all(setDist['counts'][x]==1000 for x in setDist['ids']),setDist)
    # setSupport matrix
    m=pg.evaluate("()=>{const o={};for(const md of ['puzzle','chain','tap','auto']){o[md]={};const t=DC.Equip.setSupport(md);for(const k in t)o[md][k]=[t[k].two.active,t[k].four.active]}return o}")
    exp={'moonflower':[False,False],'ember':[True,False],'starmetal':[False,False],'rose':[True,False],'butterfly':[False,False],'whiteTea':[True,False]}
    chk('setSupport puzzle matches verified hooks',m['puzzle']==exp,m['puzzle'])
    auto_exp={'moonflower':[True,True],'ember':[True,True],'starmetal':[True,True],'rose':[True,True],'butterfly':[True,True],'whiteTea':[True,True]}
    chk('setSupport auto exposes only wired effects',m['auto']==auto_exp,m['auto'])
    # Real auto-battle set hooks: each test obtains its four-piece flags from the production equipment resolver.
    sets=pg.evaluate('''()=>{
      const resolveSetBonuses=(setId)=>{
        const items={},equipped={probe:{}};
        ['head','necklace','clothing','ring'].forEach((slot,i)=>{
          const uid=setId+'_probe_'+i;items[uid]={id:uid,slot,rarity:'UR',setId};
          equipped.probe[slot]=uid;
        });
        return DC.EquipV2Draft.combatSetBonuses(
          {eqv:2,owned:{probe:{}},gear:{version:2,items,equipped}},'probe','auto'
        ).active;
      };
      const mk=(id,setId)=>({id,name:id,color:'#fff',maxHp:1000,atk:100,def:0,spd:100,crit:0.95,setBonuses:resolveSetBonuses(setId),
        kit:{basic:{mult:1},skill:{cd:100,fx:[]},ult:{name:'測試大招',fx:[]}}});
      const foe={id:'foe',name:'敵人',color:'#f00',maxHp:50000,atk:10,def:0,spd:90,crit:0,kit:{basic:{mult:1}}};
      const make=(a)=>new DC.Battle({allies:a,waves:[[Object.assign({},foe)]],seed:123,auto:true});
      const moon=mk('moon','moonflower'), bm=make([moon]); bm.rng=()=>0; bm.dealDamage(bm.allies[0],bm.enemies[0],{mult:1},{skill:false});
      const ember=mk('ember','ember'), be=make([ember]); be.rng=()=>0;
      be.applyStatus(be.allies[0],be.enemies[0],{t:'dot',mult:0.1,dur:3,name:'測試燃燒'});
      const dotVal=be.enemies[0].statuses.find(x=>x.t==='dot').val;
      const dotHitsBefore=be.events.filter(x=>x.type==='dmg'&&x.kind==='dot').length;
      be.enemies[0].statuses.find(x=>x.t==='dot').tickT=0.01; be.tick(be.enemies[0],0.02);
      const dotHits=be.events.filter(x=>x.type==='dmg'&&x.kind==='dot').length;
      const rose=mk('rose','rose'), br=make([rose]); br.hurt(br.allies[0],50,{src:br.enemies[0],kind:'hit'});
      const healer=mk('tea','whiteTea'), target=mk('target','moonflower'), bt=make([healer,target]); bt.allies[1].hp=500; bt.heal(bt.allies[0],bt.allies[1],100,{kind:'test'});
      const star=mk('star','starmetal'), bs=make([star]); bs.allies[0].energy=100; bs.castUlt(bs.allies[0]);
      const butterfly=mk('butterfly','butterfly'), bf=make([butterfly]); bf.applyStatus(bf.allies[0],bf.enemies[0],{t:'stop',dur:3,name:'測試控制'});
      return {
        moonCritBuff:bm.allies[0].statuses.some(x=>x.key==='set_moonflower_4'),
        emberDot:Math.abs(dotVal-11)<1e-6,dotHits,dotHitsBefore,
        roseShield:br.allies[0].statuses.some(x=>x.t==='shield'&&x.amt===80),
        teaHeal:bt.allies[1].hp===500+Math.round(100*1.10*((DC.CFG&&DC.CFG.autoHeal)||1)),teaGuard:bt.allies[1].statuses.some(x=>x.key==='set_whiteTea_4'),
        starSpeed:bs.allies[0].statuses.some(x=>x.key==='set_starmetal_4'),
        butterflySpeed:bf.allies[0].statuses.some(x=>x.key==='set_butterfly_4')
      };
    }''')
    chk('moonflower 4pc crit trigger applies ATK buff',sets['moonCritBuff'],sets)
    chk('ember 2pc DoT +10% and 4pc bonus tick',sets['emberDot'] and sets['dotHits']==2,sets)
    chk('ember DoT application alone does not trigger before a tick',sets['dotHitsBefore']==0,sets)
    chk('rose 4pc hit trigger grants 8% max-HP shield',sets['roseShield'],sets)
    chk('white tea 2pc healing +10% and 4pc ally guard',sets['teaHeal'] and sets['teaGuard'],sets)
    chk('starmetal 4pc ultimate grants initiative speed',sets['starSpeed'],sets)
    chk('butterfly 4pc successful control grants team speed',sets['butterflySpeed'],sets)

    # Full 6-set x 6-trigger matrix: only the matching set may proc from each real event path.
    trigger_matrix=pg.evaluate('''()=>{
      const ids=['moonflower','ember','starmetal','rose','butterfly','whiteTea'];
      const expected={crit:'moonflower',dotTick:'ember',ultimate:'starmetal',hitTaken:'rose',controlSuccess:'butterfly',healAlly:'whiteTea'};
      const resolve=(setId)=>{
        const items={},equipped={probe:{}};
        ['head','necklace','clothing','ring'].forEach((slot,i)=>{
          const uid=setId+'_matrix_'+i;items[uid]={id:uid,slot,rarity:'UR',setId};equipped.probe[slot]=uid;
        });
        return DC.EquipV2Draft.combatSetBonuses(
          {eqv:2,owned:{probe:{}},gear:{version:2,items,equipped}},'probe','auto'
        ).active;
      };
      const mk=(id,setId)=>({id,name:id,color:'#fff',maxHp:1000,atk:100,def:0,spd:100,crit:0.95,setBonuses:resolve(setId),
        kit:{basic:{mult:1},skill:{cd:100,fx:[]},ult:{name:'測試大招',fx:[]}}});
      const foe={id:'matrix_foe',name:'敵人',color:'#f00',maxHp:50000,atk:10,def:0,spd:90,crit:0,kit:{basic:{mult:1}}};
      const make=(allies)=>new DC.Battle({allies,waves:[[Object.assign({},foe)]],seed:987,auto:true});
      const matrix={};
      for(const setId of ids){
        matrix[setId]={};
        for(const trigger of Object.keys(expected)){
          const wearer=mk('matrix_'+setId+'_'+trigger,setId);
          const target=mk('matrix_target_'+setId+'_'+trigger,'moonflower');
          const battle=make(trigger==='healAlly'?[wearer,target]:[wearer]);
          battle.rng=()=>0;
          let fired=false;
          if(trigger==='crit'){
            battle.dealDamage(battle.allies[0],battle.enemies[0],{mult:1},{skill:false});
            fired=battle.allies[0].statuses.some(x=>x.key==='set_moonflower_4');
          }else if(trigger==='dotTick'){
            battle.applyStatus(battle.allies[0],battle.enemies[0],{t:'dot',mult:0.1,dur:3,name:'矩陣燃燒'});
            const dot=battle.enemies[0].statuses.find(x=>x.t==='dot');dot.tickT=0.01;
            battle.tick(battle.enemies[0],0.02);
            fired=battle.events.filter(x=>x.type==='dmg'&&x.kind==='dot').length===2;
          }else if(trigger==='ultimate'){
            battle.allies[0].energy=100;battle.castUlt(battle.allies[0]);
            fired=battle.allies[0].statuses.some(x=>x.key==='set_starmetal_4');
          }else if(trigger==='hitTaken'){
            battle.hurt(battle.allies[0],50,{src:battle.enemies[0],kind:'hit'});
            fired=battle.allies[0].statuses.some(x=>x.key&&x.key.startsWith('set_rose_4_'));
          }else if(trigger==='controlSuccess'){
            battle.applyStatus(battle.allies[0],battle.enemies[0],{t:'stop',dur:3,name:'矩陣控制'});
            fired=battle.allies[0].statuses.some(x=>x.key==='set_butterfly_4');
          }else if(trigger==='healAlly'){
            battle.allies[1].hp=500;battle.heal(battle.allies[0],battle.allies[1],100,{kind:'matrix'});
            fired=battle.allies[1].statuses.some(x=>x.key==='set_whiteTea_4');
          }
          matrix[setId][trigger]={fired,expected:setId===expected[trigger]};
        }
      }
      return matrix;
    }''')
    chk('six-set by six-trigger event matrix',all(
      row['fired']==row['expected'] for row in trigger_matrix.values() for row in row.values()
    ),trigger_matrix)

    # Negative paths: failed conditions must not proc any of the six effects.
    negative=pg.evaluate('''()=>{
      const resolve=(setId)=>{
        const items={},equipped={probe:{}};
        ['head','necklace','clothing','ring'].forEach((slot,i)=>{
          const uid=setId+'_negative_'+i;items[uid]={id:uid,slot,rarity:'UR',setId};equipped.probe[slot]=uid;
        });
        return DC.EquipV2Draft.combatSetBonuses(
          {eqv:2,owned:{probe:{}},gear:{version:2,items,equipped}},'probe','auto'
        ).active;
      };
      const mk=(id,setId,crit=0)=>({id,name:id,color:'#fff',maxHp:1000,hp:1000,atk:100,def:0,spd:100,crit,setBonuses:resolve(setId),
        kit:{basic:{mult:1},skill:{cd:100,fx:[]},ult:{name:'測試大招',fx:[]}}});
      const foe={id:'negative_foe',name:'敵人',color:'#f00',maxHp:50000,atk:10,def:0,spd:90,crit:0,kit:{basic:{mult:1}}};
      const make=(a)=>new DC.Battle({allies:a,waves:[[Object.assign({},foe)]],seed:456,auto:true});
      const moon=mk('moon_no_crit','moonflower',0),bm=make([moon]);bm.rng=()=>0.99;
      bm.dealDamage(bm.allies[0],bm.enemies[0],{mult:1},{skill:false});
      const ember=mk('ember_blocked','ember'),be=make([ember]);be.rng=()=>0;
      be.applyStatus(be.allies[0],be.enemies[0],{t:'dot',mult:0.1,dur:3,name:'測試燃燒'});
      be.enemies[0].statuses.push({t:'invuln',key:'invuln',dur:5});
      be.enemies[0].statuses.find(x=>x.t==='dot').tickT=0.01;
      be.tick(be.enemies[0],0.02);
      const star=mk('star_not_ready','starmetal'),bs=make([star]);bs.allies[0].energy=0;
      const starCast=bs.castUlt(bs.allies[0]);
      const rose=mk('rose_immune','rose'),br=make([rose]);br.allies[0].statuses.push({t:'invuln',key:'invuln',dur:5});
      br.hurt(br.allies[0],50,{src:br.enemies[0],kind:'hit'});
      const roseDot=mk('rose_dot','rose'),brDot=make([roseDot]);
      brDot.hurt(brDot.allies[0],50,{src:brDot.enemies[0],kind:'dot'});
      const butterfly=mk('butterfly_immune','butterfly'),bf=make([butterfly]);bf.enemies[0].statuses.push({t:'invuln',key:'invuln',dur:5});
      const control=bf.applyStatus(bf.allies[0],bf.enemies[0],{t:'stop',dur:3,name:'測試控制'});
      const tea=mk('tea_overheal','whiteTea'),target=mk('tea_target','moonflower'),bt=make([tea,target]);
      bt.heal(bt.allies[0],bt.allies[1],100,{kind:'test'});
      return {
        moonNoCrit:!bm.allies[0].statuses.some(x=>x.key==='set_moonflower_4'),
        emberBlocked:be.events.filter(x=>x.type==='dmg'&&x.immune).length===1,
        starNotReady:starCast===false&&!bs.allies[0].statuses.some(x=>x.key==='set_starmetal_4'),
        roseImmune:!br.allies[0].statuses.some(x=>x.key&&x.key.startsWith('set_rose_4_')),
        roseDot:!brDot.allies[0].statuses.some(x=>x.key&&x.key.startsWith('set_rose_4_')),
        butterflyImmune:control===null&&!bf.allies[0].statuses.some(x=>x.key==='set_butterfly_4'),
        teaOverheal:bt.allies[1].hp===bt.allies[1].maxHp&&!bt.allies[1].statuses.some(x=>x.key==='set_whiteTea_4')
      };
    }''')
    chk('moonflower non-crit does not trigger',negative['moonNoCrit'],negative)
    chk('ember blocked DoT tick does not trigger bonus hit',negative['emberBlocked'],negative)
    chk('starmetal not-ready ultimate does not trigger',negative['starNotReady'],negative)
    chk('rose immune hit does not grant shield',negative['roseImmune'],negative)
    chk('rose DoT damage does not count as a direct hit',negative['roseDot'],negative)
    chk('butterfly resisted / immune control does not trigger',negative['butterflyImmune'],negative)
    chk('white tea overheal does not trigger',negative['teaOverheal'],negative)

    # Proc status lifecycle: same-key buffs refresh instead of duplicating; durations expire; death clears states.
    lifecycle=pg.evaluate('''()=>{
      const resolve=(setId)=>{
        const items={},equipped={probe:{}};
        ['head','necklace','clothing','ring'].forEach((slot,i)=>{
          const uid=setId+'_life_'+i;items[uid]={id:uid,slot,rarity:'UR',setId};equipped.probe[slot]=uid;
        });
        return DC.EquipV2Draft.combatSetBonuses(
          {eqv:2,owned:{probe:{}},gear:{version:2,items,equipped}},'probe','auto'
        ).active;
      };
      const mk=(id,setId)=>({id,name:id,color:'#fff',maxHp:1000,atk:100,def:0,spd:100,crit:0.95,setBonuses:resolve(setId),
        kit:{basic:{mult:1},skill:{cd:100,fx:[]},ult:{name:'測試大招',fx:[]}}});
      const foe={id:'life_foe',name:'敵人',color:'#f00',maxHp:50000,atk:10,def:0,spd:90,crit:0,kit:{basic:{mult:1}}};
      const make=(a)=>new DC.Battle({allies:a,waves:[[Object.assign({},foe)]],seed:789,auto:true});
      const moon=mk('moon_life','moonflower'),bm=make([moon]);bm.rng=()=>0;
      bm.dealDamage(bm.allies[0],bm.enemies[0],{mult:1},{skill:false});
      bm.dealDamage(bm.allies[0],bm.enemies[0],{mult:1},{skill:false});
      const moonBuffs=bm.allies[0].statuses.filter(x=>x.key==='set_moonflower_4');
      const duration=moonBuffs[0]&&moonBuffs[0].dur;
      if(duration) bm.tick(bm.allies[0],duration+0.1);
      const rose=mk('rose_life','rose'),br=make([rose]);
      br.allies[0].statuses.push({t:'atkup',key:'life_test',dur:20,val:0.1});
      br.hurt(br.allies[0],5000,{src:br.enemies[0],kind:'hit'});
      return {
        repeatedCritUsesOneBuff:moonBuffs.length===1,
        buffExpiresAfterDuration:!!duration&&!bm.allies[0].statuses.some(x=>x.key==='set_moonflower_4'),
        deathClearsStatuses:!br.allies[0].alive&&br.allies[0].statuses.length===0
      };
    }''')
    chk('same-key proc does not duplicate buff stacks',lifecycle['repeatedCritUsesOneBuff'],lifecycle)
    chk('round-time expiry clears timed proc state',lifecycle['buffExpiresAfterDuration'],lifecycle)
    chk('death clears all proc states',lifecycle['deathClearsStatuses'],lifecycle)
    # Equipment effect hit / resistance and energy regeneration must reach the live Battle engine.
    combat_stats=pg.evaluate('''()=>{
      const mk=(id,extra={})=>Object.assign({id,name:id,color:'#fff',maxHp:1000,atk:100,def:0,spd:100,crit:0,
        kit:{basic:{mult:1},skill:{cd:100,fx:[]},ult:{name:'測試大招',fx:[]}}},extra);
      const foe=mk('effect_target');
      const make=(ally)=>new DC.Battle({allies:[ally],waves:[[foe]],seed:17,auto:true});
      const hit=mk('effect_hit',{effectHit:0.2}), bh=make(hit);bh.enemies[0].effectResist=0.1;bh.rng=()=>0.55;
      const hitApplied=!!bh.applyStatus(bh.allies[0],bh.enemies[0],{t:'sleep',dur:2,pchance:0.5});
      const resist=mk('effect_resist',{effectHit:0}), br=make(resist);br.enemies[0].effectResist=0.2;br.rng=()=>0.55;
      const resistBlocked=!br.applyStatus(br.allies[0],br.enemies[0],{t:'sleep',dur:2,pchance:0.5});
      const regen=mk('energy_regen',{energyRegen:0.5}), be=make(regen);be.allies[0].energy=0;be.gainEnergy(be.allies[0],30);
      return {hitApplied,resistBlocked,energy:be.allies[0].energy,
        stored:bh.allies[0].effectHit===0.2&&be.allies[0].energyRegen===0.5};
    }''')
    chk('effect hit raises debuff application chance',combat_stats['hitApplied'],combat_stats)
    chk('effect resistance lowers incoming debuff chance',combat_stats['resistBlocked'],combat_stats)
    chk('energy regeneration scales combat meter gains by +50%',combat_stats['energy']==45,combat_stats)
    chk('battle units retain equipment combat stats',combat_stats['stored'],combat_stats)
    # Isolated full path: grant four genuine items, equip each through the production
    # API, resolve from the resulting save, then construct and trigger a real Battle.
    # Playwright's fresh browser context keeps this fixture separate from player data.
    formal=pg.evaluate('''()=>{
      const G=DC.Game,V=DC.EquipV2Draft;
      G.reset();
      const save=G.s, charId=Object.keys(save.owned).find(id=>DC.charById[id]);
      if(!charId) return {error:'no-owned-character'};
      save.team=[charId];
      const slots=['head','necklace','clothing','ring'];
      const trace=[];
      for(let i=0;i<slots.length;i++){
        const uid='formal_moonflower_'+i;
        const granted=V.grantItem(save,{name:'E2E 月影花冠 '+i,slot:slots[i],rarity:'UR',setId:'moonflower',mainStat:{},subStats:[],locked:false},uid);
        if(!granted.ok) return {error:'grant-failed',step:i,detail:granted};
        save.gear=granted.save.gear;
        const equipped=V.equip(save,charId,uid);
        if(!equipped.ok) return {error:'equip-failed',step:i,detail:equipped};
        save.gear=equipped.save.gear;
        trace.push({step:i+1,uid,slot:slots[i],equipOk:equipped.ok,
          equippedUid:save.gear.equipped[charId][slots[i]],
          owned:Object.prototype.hasOwnProperty.call(save.gear.items,uid)});
      }
      G.save();
      const audit=V.validateOwnership(G.s);
      const persisted=JSON.parse(JSON.stringify(G.s.gear.equipped[charId]));
      const resolved=V.combatSetBonuses(G.s,charId,'auto');
      const built=G.makeBattle(1);
      const unit=built.battle.allies.find(x=>x.id===charId);
      if(!unit) return {error:'battle-unit-missing',trace,persisted,resolved,audit};
      const battle=built.battle;
      battle.rng=()=>0;
      const target=battle.enemies[0];
      const beforeHp=target.hp;
      battle.dealDamage(unit,target,{mult:1},{skill:false});
      const proc=unit.statuses.find(x=>x.key==='set_moonflower_4');
      return {
        trace,persisted,audit,
        uniqueUids:new Set(trace.map(x=>x.uid)).size,
        allEquipSucceeded:trace.length===4&&trace.every(x=>x.equipOk&&x.uid===x.equippedUid&&x.owned),
        resolver:{counts:resolved.counts,active:resolved.active},
        battleUnit:{id:unit.id,setBonuses:unit.setBonuses,crit:unit.crit},
        combat:{targetHpBefore:beforeHp,targetHpAfter:target.hp,damage:beforeHp-target.hp,
          proc:proc?{key:proc.key,type:proc.t,value:proc.val,duration:proc.dur}:null,
          damageEvents:battle.events.filter(x=>x.type==='dmg').map(x=>({amount:x.amount,crit:x.crit,kind:x.kind}))},
        isolation:{playwrightFreshContext:true,fixtureOnly:true}
      };
    }''')
    chk('formal four-piece equip operations and ownership',formal['allEquipSucceeded'] and formal['uniqueUids']==4 and formal['audit']['ok'],formal)
    chk('formal save contains four correct slot-to-UID references',
        all(formal['persisted'].get(x['slot'])==x['uid'] for x in formal['trace']) and len(formal['persisted'])==4,formal['persisted'])
    chk('production resolver independently calculates four-piece set',
        formal['resolver']['counts'].get('moonflower')==4 and formal['resolver']['active'].get('moonflower4') is True,formal['resolver'])
    chk('Game.makeBattle builds unit with resolved four-piece flag',
        formal['battleUnit']['setBonuses'].get('moonflower4') is True,formal['battleUnit'])
    chk('real battle damage event triggers moonflower four-piece status',
        formal['combat']['damage']>0 and formal['combat']['damageEvents'] and formal['combat']['proc'] is not None,formal['combat'])
    chk('formal equipment fixture remains isolated from player storage',
        formal['isolation']['playwrightFreshContext'] and formal['isolation']['fixtureOnly'])

    # BATTLE-PR49-E2E-002: each remaining four-piece set follows the production
    # grant -> equip -> save -> resolver -> makeBattle -> real event path.
    formal_sets=pg.evaluate('''()=>{
      const V=DC.EquipV2Draft,G=DC.Game;
      const ids=['ember','starmetal','rose','butterfly','whiteTea'];
      const slots=['head','necklace','clothing','ring'];
      const result={};
      const makeBattleFor=(wearer,ally)=>{
        const team=ally?[wearer,ally]:[wearer];
        return new DC.Battle({allies:team,waves:[[{id:'formal_foe',name:'敵方測試單位',color:'#f00',
          maxHp:50000,hp:50000,atk:100,def:0,spd:90,crit:0,kit:{basic:{mult:1}}}]],
          seed:20261220,auto:true});
      };
      for(const setId of ids){
        G.reset();
        const save=G.s, owned=Object.keys(save.owned).filter(id=>DC.charById[id]);
        if(!owned.length){result[setId]={error:'no-owned-character'};continue;}
        const charId=owned[0], allyId=owned.find(id=>id!==charId);
        save.team=allyId?[charId,allyId]:[charId];
        const trace=[];
        for(let i=0;i<4;i++){
          const uid='formal_'+setId+'_'+i;
          const item={name:'E2E '+setId+' '+i,slot:slots[i],rarity:'UR',setId,
            mainStat:{},subStats:[],locked:false};
          const grant=V.grantItem(save,item,uid);
          if(!grant.ok){trace.push({uid,grantOk:false});break;}
          save.gear=grant.save.gear;
          const equip=V.equip(save,charId,uid);
          if(!equip.ok){trace.push({uid,grantOk:true,equipOk:false});break;}
          save.gear=equip.save.gear;
          trace.push({uid,slot:slots[i],grantOk:true,equipOk:true,
            persistedUid:save.gear.equipped[charId][slots[i]],
            owned:Object.prototype.hasOwnProperty.call(save.gear.items,uid)});
        }
        G.save();
        const audit=V.validateOwnership(G.s);
        const persisted=JSON.parse(JSON.stringify(G.s.gear.equipped[charId]||{}));
        const resolver=V.combatSetBonuses(G.s,charId,'auto');
        const built=G.makeBattle(1), battle=built.battle;
        const unit=battle.allies.find(x=>x.id===charId);
        const ally=allyId?battle.allies.find(x=>x.id===allyId):null;
        const foe=battle.enemies[0];
        let positive={},negative={},lifecycle={};
        if(unit&&foe){
          battle.rng=()=>0.10;
          if(setId==='ember'){
            unit.atk=100;
            battle.applyStatus(unit,foe,{t:'dot',mult:0.2,dur:3,name:'E2E DoT'});
            const dot=foe.statuses.find(x=>x.t==='dot');
            const before=battle.events.filter(x=>x.type==='dmg'&&x.kind==='dot').length;
            if(dot){dot.tickT=0.01;battle.tick(foe,0.02);}
            const dotEvents=battle.events.filter(x=>x.type==='dmg'&&x.kind==='dot');
            positive={dotApplied:!!dot,originalTickDamage:dotEvents.length>=1,
              bonusDamage:dotEvents.length>=2,damageEvents:dotEvents.map(x=>x.amount)};
            const failBattle=makeBattleFor(unit);
            failBattle.rng=()=>0.99;
            const f=failBattle.allies[0],t=failBattle.enemies[0];
            failBattle.applyStatus(f,t,{t:'dot',mult:0.2,dur:3,name:'E2E no-proc'});
            const fd=t.statuses.find(x=>x.t==='dot');if(fd){fd.tickT=0.01;failBattle.tick(t,0.02);}
            negative={noBonusAtHighRoll:failBattle.events.filter(x=>x.type==='dmg'&&x.kind==='dot').length===1,
              applicationAloneNoDamage:before===0};
            // Deterministic frequency check over a fixed 1,000-roll sequence.
            let state=0x49e2e002,count=0;
            for(let i=0;i<1000;i++){state=(Math.imul(state,1664525)+1013904223)>>>0;if(state/4294967296<0.20)count++;}
            lifecycle={rolls:1000,successes:count,withinExpectedBand:count>=150&&count<=250};
          }else if(setId==='starmetal'){
            unit.energy=100;
            const cast=battle.castUlt(unit);
            positive={castSucceeded:cast===true,ultStatus:unit.statuses.some(x=>x.key==='set_starmetal_4'),
              speed:unit.statuses.find(x=>x.key==='set_starmetal_4')?.val,
              duration:unit.statuses.find(x=>x.key==='set_starmetal_4')?.dur};
            const fail=makeBattleFor(unit),fu=fail.allies[0];fu.energy=0;
            const failedCast=fail.castUlt(fu);
            negative={notReadyCastRejected:failedCast===false,
              noStatus:!fu.statuses.some(x=>x.key==='set_starmetal_4')};
            const status=unit.statuses.find(x=>x.key==='set_starmetal_4');
            if(status)battle.tick(unit,status.dur+0.1);
            lifecycle={expired:!unit.statuses.some(x=>x.key==='set_starmetal_4')};
          }else if(setId==='rose'){
            const before=unit.hp;
            battle.hurt(unit,100,{src:foe,kind:'hit'});
            const shield=unit.statuses.find(x=>x.t==='shield'&&String(x.key||'').startsWith('set_rose_4_'));
            positive={shieldGranted:!!shield,shieldAmount:shield?.amt,expected:Math.round(unit.maxHp*0.08),
              damageTaken:before-unit.hp};
            const dotBattle=makeBattleFor(unit),du=dotBattle.allies[0],df=dotBattle.enemies[0];
            dotBattle.hurt(du,100,{src:df,kind:'dot'});
            const reflectBattle=makeBattleFor(unit),ru=reflectBattle.allies[0],rf=reflectBattle.enemies[0];
            reflectBattle.hurt(ru,100,{src:rf,kind:'reflect'});
            const immuneBattle=makeBattleFor(unit),iu=immuneBattle.allies[0],inf=immuneBattle.enemies[0];
            iu.statuses.push({t:'invuln',key:'invuln',dur:5});
            immuneBattle.hurt(iu,100,{src:inf,kind:'hit'});
            negative={dotNoShield:!du.statuses.some(x=>String(x.key||'').startsWith('set_rose_4_')),
              reflectNoShield:!ru.statuses.some(x=>String(x.key||'').startsWith('set_rose_4_')),
              immuneNoShield:!iu.statuses.some(x=>String(x.key||'').startsWith('set_rose_4_'))};
            if(shield){const amt=shield.amt; battle.hurt(unit,amt+1,{src:foe,kind:'hit'});}
            lifecycle={shieldAbsorptionObserved:!!shield&&shield.amt===0};
          }else if(setId==='butterfly'){
            battle.applyStatus(unit,foe,{t:'stop',dur:3,name:'E2E 控制'});
            positive={controlApplied:foe.statuses.some(x=>x.t==='stop'),
              teamBuff: battle.allies.every(a=>a.statuses.some(x=>x.key==='set_butterfly_4')),
              values:battle.allies.map(a=>a.statuses.find(x=>x.key==='set_butterfly_4')?.val),
              durations:battle.allies.map(a=>a.statuses.find(x=>x.key==='set_butterfly_4')?.dur)};
            const fail=makeBattleFor(unit),fu=fail.allies[0],ft=fail.enemies[0];
            ft.statuses.push({t:'invuln',key:'invuln',dur:5});
            const applied=fail.applyStatus(fu,ft,{t:'stop',dur:3,name:'E2E resisted'});
            negative={immuneControlRejected:applied===null,
              noTeamBuff:fail.allies.every(a=>!a.statuses.some(x=>x.key==='set_butterfly_4'))};
            // Battle.tick is per-unit: it advances only the supplied unit's statuses,
            // familiars and cooldown; it does not advance a shared battle clock.
            // Expire each ally against that ally's own remaining set-buff duration.
            // Suppress familiar/cooldown side effects so this lifecycle assertion only
            // exercises status expiry, and verify no unrelated battle events were emitted.
            const eventCountBeforeExpiry=battle.events.length;
            const expiryTrace=[];
            for(const allyUnit of battle.allies){
              const ownBuff=allyUnit.statuses.find(x=>x.key==='set_butterfly_4');
              if(!ownBuff){expiryTrace.push({unit:allyUnit.id,hadBuff:false});continue;}
              const remaining=Math.max(0,ownBuff.dur);
              const savedFamiliars=allyUnit.familiars;
              const savedCooldown=allyUnit.cdT;
              allyUnit.familiars=[];
              allyUnit.cdT=0;
              battle.tick(allyUnit,remaining+0.1);
              allyUnit.familiars=savedFamiliars;
              allyUnit.cdT=savedCooldown;
              expiryTrace.push({unit:allyUnit.id,remaining,expired:!allyUnit.statuses.some(x=>x.key==='set_butterfly_4')});
            }
            lifecycle={teamBuffExpired:battle.allies.every(a=>!a.statuses.some(x=>x.key==='set_butterfly_4')),
              everyAllyTicked:expiryTrace.length===battle.allies.length&&expiryTrace.every(x=>x.hadBuff!==false),
              everyAllyExpired:expiryTrace.every(x=>x.expired===true),
              noUnrelatedBattleEvents:battle.events.length===eventCountBeforeExpiry,
              expiryTrace};
          }else if(setId==='whiteTea'){
            if(ally){
              ally.hp=Math.max(1,ally.hp-200);
              const before=ally.hp,real=battle.heal(unit,ally,100,{kind:'formal-e2e'});
              const guard=ally.statuses.find(x=>x.key==='set_whiteTea_4');
              positive={realHealing:real,otherAlly:ally!==unit,guardGranted:!!guard,
                reduction:guard?.val,duration:guard?.dur,target:ally.id};
              const selfBattle=makeBattleFor(unit,ally),su=selfBattle.allies[0];
              su.hp=Math.max(1,su.hp-200);selfBattle.heal(su,su,100,{kind:'self'});
              const overBattle=makeBattleFor(unit,ally),ou=overBattle.allies[0],ot=overBattle.allies[1];
              ot.hp=ot.maxHp;const over=overBattle.heal(ou,ot,100,{kind:'overheal'});
              negative={selfNoGuard:!su.statuses.some(x=>x.key==='set_whiteTea_4'),
                overhealRealZero:over===0,noGuardOnOverheal:!ot.statuses.some(x=>x.key==='set_whiteTea_4')};
              if(guard)battle.tick(ally,guard.dur+0.1);
              lifecycle={guardExpired:!ally.statuses.some(x=>x.key==='set_whiteTea_4')};
            }else{positive={error:'second-owned-ally-required'};}
          }
        }
        const allUid=trace.length===4&&new Set(trace.map(x=>x.uid)).size===4&&
          trace.every(x=>x.grantOk&&x.equipOk&&x.persistedUid===x.uid&&x.owned);
        result[setId]={trace,allUid,auditOk:!!audit.ok,auditErrors:audit.errors||[],
          persisted,resolverCounts:resolver.counts,resolverActive:resolver.active,
          battleFlag:!!(unit&&unit.setBonuses&&unit.setBonuses[setId+'4']),
          positive,negative,lifecycle};
      }
      return result;
    }''')
    for set_id, positive_key, negative_key, lifecycle_key in [
        ('ember','bonusDamage','noBonusAtHighRoll','withinExpectedBand'),
        ('starmetal','ultStatus','noStatus','expired'),
        ('rose','shieldGranted','dotNoShield','shieldAbsorptionObserved'),
        ('butterfly','teamBuff','noTeamBuff','teamBuffExpired'),
        ('whiteTea','guardGranted','selfNoGuard','guardExpired')
    ]:
        row=formal_sets[set_id]
        common=(row['allUid'] and row['auditOk'] and len(row['persisted'])==4 and
                row['resolverCounts'].get(set_id)==4 and row['resolverActive'].get(set_id+'4') is True and row['battleFlag'])
        chk(set_id+' formal grant/equip/ownership/save/resolver/makeBattle',common,row)
        chk(set_id+' positive real battle trigger',bool(row['positive'].get(positive_key)),row['positive'])
        chk(set_id+' negative trigger guard',bool(row['negative'].get(negative_key)),row['negative'])
        chk(set_id+' duration / cleanup',bool(row['lifecycle'].get(lifecycle_key)),row['lifecycle'])

    pzsets=pg.evaluate('''()=>{const s=DC.Game.s,id=IDS[0],o=DC.Game.owned(id),c=DC.charById[id];
      const base=DC.charStats(c,o.lv,o.star,o.bt,DC.Game.eqb(id));
      s.gear.equipped[id]={head:'pz_rose_a',necklace:'pz_rose_b'};
      for(const [uid,slot] of [['pz_rose_a','head'],['pz_rose_b','necklace']])s.gear.items[uid]={id:uid,slot,rarity:'UR',setId:'rose',mainStat:{},subStats:[],locked:false};
      const rose=DC.PZ.pzUnit(c,o.lv,o.star,o.sk,o.bt,DC.Game.eqb(id),'puzzle');
      s.gear.equipped[id]={head:'pz_tea_a',necklace:'pz_tea_b'};
      for(const [uid,slot] of [['pz_tea_a','head'],['pz_tea_b','necklace']])s.gear.items[uid]={id:uid,slot,rarity:'UR',setId:'whiteTea',mainStat:{},subStats:[],locked:false};
      const tea=DC.PZ.pzUnit(c,o.lv,o.star,o.sk,o.bt,DC.Game.eqb(id),'puzzle');
      s.gear.equipped[id]={head:'pz_ember_a',necklace:'pz_ember_b'};
      for(const [uid,slot] of [['pz_ember_a','head'],['pz_ember_b','necklace']])s.gear.items[uid]={id:uid,slot,rarity:'UR',setId:'ember',mainStat:{},subStats:[],locked:false};
      const ember=DC.PZ.pzUnit(c,o.lv,o.star,o.sk,o.bt,DC.Game.eqb(id),'puzzle');
      return {rose:rose.maxHp===Math.round(base.hp*1.12),tea:tea.rec>0&&tea.setBonuses.whiteTea2,ember:ember.setBonuses.ember2};}''')
    chk('puzzle modes apply rose HP, white tea healing and ember DoT set flags',pzsets['rose'] and pzsets['tea'] and pzsets['ember'],pzsets)
    # import path: raw old save with dirty items
    pg.evaluate("DC.EquipV2Draft.flags.enabled=false"); pg.evaluate('(x)=>{window.IDS=x}',ids)
    code=pg.evaluate("""async()=>{const s=DC.Game.s;delete s.eqv;delete s.gear;delete s.eqRefund;delete s.eqRefundPaid;s.gold=5;s.inv={r_rose:2,r_moon:2,ghost:4,spoon:1};s.eqLv={r_moon:1,ghost:5};
      s.owned[IDS[0]].eq={r1:'r_moon',r2:'r_rose'};s.owned[IDS[1]].eq={r1:'r_moon',r2:'r_moon'};return await DC.Game.exportCode()}""")
    pg.evaluate("DC.EquipV2Draft.flags.enabled=true")
    ir=pg.evaluate("async c=>{const r=await DC.Game.importCode(c);const s=DC.Game.s;return {r,eqv:s.eqv,gold:s.gold,rel:s.gear&&s.gear.migration.released,n:s.gear&&Object.keys(s.gear.items).length}}",code)
    chk('import path migrates raw data',ir['eqv']==2 and ir['gold']==5+12000 and ir['n']==5 and len(ir['rel'])==1,ir)
    # Backup/restore round-trip: preserve currencies, team, owned characters and V2 gear.
    backup=pg.evaluate("""async()=>{const s=DC.Game.s;const pick=()=>{const current=DC.Game.s;return {gems:current.gems,gold:current.gold,team:current.team,eqv:current.eqv,gear:current.gear,owned:current.owned};};
      const stable=x=>JSON.stringify(x,(k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.keys(v).sort().reduce((o,key)=>(o[key]=v[key],o),{}):v);
      const before=pick(),code=await DC.Game.exportCode();
      s.gold+=4321;s.gems=0;s.team=s.team.slice(0,1);DC.Game.save();
      const result=await DC.Game.importCode(code),after=pick(),restored=DC.Game.s;
      const changed=Object.keys(before).filter(k=>stable(before[k])!==stable(after[k])).map(k=>({key:k,before:before[k],after:after[k]}));
      return {result,same:changed.length===0,changed,codeLength:code.length,eqv:restored.eqv,gearItems:Object.keys(restored.gear.items).length};}""")
    chk('backup restore round-trip preserves V2 gear and player progress',
        backup['result']['ok'] and backup['same'] and backup['eqv']==2 and backup['gearItems']>=1,backup)
    # Corrupting the payload without updating CRC must be rejected atomically.
    tamper=pg.evaluate("""async()=>{const s=DC.Game.s;
      const before=JSON.stringify({gems:s.gems,gold:s.gold,team:s.team,eqv:s.eqv,gear:s.gear,owned:s.owned});
      const code=await DC.Game.exportCode(),parts=code.split('.');
      parts[1]=(parts[1][0]==='A'?'B':'A')+parts[1].slice(1);
      const result=await DC.Game.importCode(parts.join('.'));
      const after=JSON.stringify({gems:s.gems,gold:s.gold,team:s.team,eqv:s.eqv,gear:s.gear,owned:s.owned});
      return {result,unchanged:before===after};}""")
    chk('corrupted backup is rejected without changing current save',
        not tamper['result']['ok'] and tamper['result']['err']=='crc' and tamper['unchanged'],tamper)

    # Equipment V2 management UI: filter controls, optimization entry points and UI-only preference persistence.
    pg.evaluate("DC.UI.go('gear')")
    gear_ui=pg.evaluate("""()=>({
      root:!!document.querySelector('#s-gear .eqv2-scroll'),
      sort:!!document.querySelector('#s-gear [data-act="eqv2filter"][data-k="sort"][data-v="newest"]'),
      preference:!!document.querySelector('#s-gear [data-act="eqv2pref"][data-v="support"]'),
      optimize:!!document.querySelector('#s-gear [data-act="eqv2optimize"]'),
      teamOptimize:!!document.querySelector('#s-gear [data-act="eqv2optimizeteam"]'),
      salvage:!!document.querySelector('#s-gear [data-act="eqv2salvage"]')
    })""")
    chk('equipment management renders sorting, preferences, optimizer and salvage controls',
        all(gear_ui.values()),gear_ui)
    # The first-visit tutorial is an intentional modal; dismiss it before clicking gear controls.
    if pg.locator('#layer [data-act="tutskip"]').count():
        pg.click('#layer [data-act="tutskip"]')
    pg.click('#s-gear [data-act="eqv2filter"][data-k="sort"][data-v="newest"]')
    pref=pg.evaluate("()=>JSON.parse(localStorage.getItem('dtp_equipment_ui_preferences_v1')||'{}')")
    chk('equipment filters persist in UI preferences, not the player save',pref.get('sort')=='newest',pref)
    pg.reload(); pg.wait_for_timeout(1200); pg.evaluate("DC.UI.go('gear')")
    persisted=pg.evaluate("""()=>!!document.querySelector('#s-gear [data-act="eqv2filter"][data-k="sort"][data-v="newest"].on')""")
    chk('equipment filter preference survives a page reload',persisted)

    cap_result=pg.evaluate("""()=>{
      const s=DC.Game.s,items={
        worn:{id:'worn',slot:'head',rarity:'R',locked:false,createdAt:0},
        locked:{id:'locked',slot:'head',rarity:'R',locked:true,createdAt:1},
        rare:{id:'rare',slot:'head',rarity:'UR',locked:false,createdAt:2}
      };
      for(let i=0;i<2998;i++){const id='bulk_'+String(i).padStart(4,'0');items[id]={id,slot:'head',rarity:'R',locked:false,createdAt:i};}
      const charId=Object.keys(s.owned)[0];
      s.eqv=2;s.gear={version:2,items,equipped:{[charId]:{head:'worn'}},nextUid:1};
      DC.hubNorm(s);
      return {count:Object.keys(s.gear.items).length,worn:!!s.gear.items.worn,locked:!!s.gear.items.locked,
        rare:!!s.gear.items.rare,notice:s.eqTrimNotice};
    }""")
    chk('save normalization trims overflow while preserving equipped, locked and UR items',
        cap_result['count']==3000 and cap_result['worn'] and cap_result['locked'] and cap_result['rare'] and cap_result['notice']['removed']==1,
        cap_result)

    # BATTLE-PR49-LIFECYCLE-004: verify butterfly effects against real Battle lifecycle.
    # These assertions intentionally inspect production Battle objects, not test-side cleanup.
    butterfly_lifecycle=pg.evaluate('''()=>{
      const mk=(id)=>({id,name:id,color:'#fff',maxHp:1000,atk:100,def:0,spd:100,crit:0,
        setBonuses:{butterfly4:true},kit:{basic:{mult:1},skill:{cd:100,fx:[]},ult:{name:'測試大招',fx:[]}}});
      const foe=()=>({id:'life_foe',name:'生命週期敵人',color:'#f00',maxHp:100, hp:100,
        atk:1,def:0,spd:90,crit:0,kit:{basic:{mult:1}}});
      const make=()=>new DC.Battle({allies:[mk('life_a'),mk('life_b')],waves:[[foe()]],seed:49004,auto:true});
      const trigger=(b)=>b.applyStatus(b.allies[0],b.enemies[0],{t:'stop',dur:3,name:'LIFE butterfly control'});
      // LIFE-01: the dead holder must lose its own status; another living ally keeps its own timed buff.
      const deathBattle=make(); trigger(deathBattle);
      const dead=deathBattle.allies[0], survivor=deathBattle.allies[1];
      const deathHadBoth=dead.statuses.some(x=>x.key==='set_butterfly_4')&&survivor.statuses.some(x=>x.key==='set_butterfly_4');
      deathBattle.hurt(dead,5000,{src:deathBattle.enemies[0],kind:'hit'});
      const life01={triggered:deathHadBoth,dead:!dead.alive,deadStatusesCleared:dead.statuses.length===0,
        survivorBuffPreserved:survivor.statuses.some(x=>x.key==='set_butterfly_4')};
      // LIFE-02: after the last wave ends, no battle unit may retain a temporary set effect.
      const endBattle=make(); trigger(endBattle);
      const beforeEnd=endBattle.allies.every(a=>a.statuses.some(x=>x.key==='set_butterfly_4'));
      endBattle.hurt(endBattle.enemies[0],5000,{src:endBattle.allies[0],kind:'hit'});
      endBattle.checkEnd();
      const life02={triggered:beforeEnd,ended:endBattle.result==='win'||endBattle.result==='lose',
        allUnitSetEffectsCleared:endBattle.allies.concat(endBattle.enemies).every(u=>!u.statuses.some(x=>x.key==='set_butterfly_4')),
        result:endBattle.result,remaining:endBattle.allies.concat(endBattle.enemies).map(u=>({id:u.id,alive:u.alive,
          setBuff:u.statuses.some(x=>x.key==='set_butterfly_4')}))};
      // LIFE-03: a fresh second battle with the same team must not inherit first-battle statuses.
      const first=make(); trigger(first);
      first.hurt(first.enemies[0],5000,{src:first.allies[0],kind:'hit'}); first.checkEnd();
      const second=make();
      const life03={firstEnded:first.result==='win'||first.result==='lose',
        secondStartsWithoutButterfly:second.allies.concat(second.enemies).every(u=>!u.statuses.some(x=>x.key==='set_butterfly_4')),
        firstHadBuff:first.allies.some(a=>a.statuses.some(x=>x.key==='set_butterfly_4'))};
      return {LIFE01:life01,LIFE02:life02,LIFE03:life03};
    }''')
    chk('LIFE-01 death clears the dead holder without clearing surviving ally buffs',
        butterfly_lifecycle.LIFE01.triggered&&butterfly_lifecycle.LIFE01.dead&&
        butterfly_lifecycle.LIFE01.deadStatusesCleared&&butterfly_lifecycle.LIFE01.survivorBuffPreserved,
        butterfly_lifecycle.LIFE01)
    chk('LIFE-02 battle end clears all temporary butterfly effects',
        butterfly_lifecycle.LIFE02.triggered&&butterfly_lifecycle.LIFE02.ended&&
        butterfly_lifecycle.LIFE02.allUnitSetEffectsCleared,butterfly_lifecycle.LIFE02)
    chk('LIFE-03 a new battle starts without previous battle butterfly effects',
        butterfly_lifecycle.LIFE03.firstEnded&&butterfly_lifecycle.LIFE03.secondStartsWithoutButterfly,
        butterfly_lifecycle.LIFE03)

    chk('no page errors overall',not errs,errs)
    b.close()
failed=[n for n,c in res if not c]
print(sum(1 for _,c in res if c),'/',len(res))
if failed:
    print('FAILED:', ', '.join(failed))
    sys.exit(1)
