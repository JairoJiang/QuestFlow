import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh, valid } from '../model.js';
import { snapshot, reconcile, equal } from '../sync-model.js';
const focus=(id,value)=>({id,kind:'focus',value,quest:'',date:'2026-12-03T01:00:00Z'});
test('offline records from two devices merge without duplicate IDs or timer state',()=>{
  const base=snapshot(fresh());
  const local=snapshot({...base,records:[focus('a',60)],timer:{id:'timer'}});
  const remote={...base,records:[focus('b',120)]};
  const merged=reconcile(base,local,remote,valid);
  assert.deepEqual(merged.records.map(r=>r.id),['a','b']);
  assert.equal(merged.timer,null);
  assert.ok(equal(reconcile(base,merged,remote,valid),merged));
});
test('stale edits and deletes of the same record produce a conflict',()=>{
  const base={...fresh(),records:[focus('a',60)]};
  const edited={...base,records:[focus('a',120)]};
  const deleted={...base,records:[]};
  assert.equal(reconcile(base,edited,deleted,valid),null);
  assert.deepEqual(reconcile(base,base,deleted,valid),deleted);
});
test('same record retry is idempotent and theme changes remain independent',()=>{
  const base=fresh();
  const recorded={...base,records:[focus('a',60)]};
  const remote={...recorded,theme:'art-deco'};
  assert.deepEqual(reconcile(base,recorded,remote,valid),remote);
});
test('cloud snapshots compare structurally after the Postgres JSONB round trip',()=>{
  assert.ok(equal({id:'a',value:60},{value:60,id:'a'}));
  assert.equal(equal([1,2],[2,1]),false);
});

test('two devices can create different goals with different remembered dates',()=>{
  const base=fresh();
  const create=(id,start)=>({...base,lastQuestDates:{start,due:''},quests:[{
    id,name:id,description:'',category:'学习',icon:'◇',unit:'项',type:'count',
    status:'active',priority:'中',color:'#73aa99',start,due:'',total:10,
    updated:start+'T00:00:00Z',items:[]
  }]});
  const local=create('a','2026-12-08'), remote=create('b','2026-12-09');
  const merged=reconcile(base,local,remote,valid);
  assert.deepEqual(merged.quests.map(q=>q.id),['a','b']);
  assert.deepEqual(merged.lastQuestDates,local.lastQuestDates);
});
