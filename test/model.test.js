import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh, progress, elapsed, valid, stats } from '../model.js';
const q = { id:'q',name:'Reading',description:'',category:'Study',icon:'◇',unit:'pages',type:'count',color:'#abcdef',priority:'中',status:'active',start:'2026-11-01',due:'',updated:'2026-11-01T10:00:00Z',total:10,items:[] };
const record = (kind,value,extra={}) => ({ id:crypto.randomUUID(),kind,value,quest:'q',date:'2026-11-01T10:00:00Z',...extra });
test('time accounting, overshoot, correction and XP recomputation', () => {
  const data=fresh();
  data.quests.push(q);
  const focus=record('focus',3600);
  const delta=record('delta',12);
  data.records.push(focus,delta);
  assert.equal(progress(q,data.records).amount,12);
  assert.equal(progress(q,data.records).percent,100);
  assert.equal(stats(data).xp,160);
  delta.value=8;
  assert.equal(stats(data).xp,60);
  assert.equal(progress({...q,type:'time'},data.records).amount,9);
  assert.ok(valid(data));
  data.records.push(focus);
  assert.equal(valid(data),false);
});
test('weighted milestones and revocation', () => {
  const quest={...q,type:'milestone',items:[{id:'a',name:'A',weight:2},{id:'b',name:'B',weight:8}]};
  const data={...fresh(),quests:[quest],records:[record('mark',1,{item:'b'})]};
  assert.equal(progress(quest,data.records).percent,80);
  assert.equal(stats(data).xp,20);
  data.records.push(record('mark',0,{item:'b',date:'2026-11-02T00:00:00Z'}));
  assert.equal(progress(quest,data.records).percent,0);
  assert.equal(stats(data).xp,0);
  assert.ok(valid(data));
});
test('paused and expired timers', () => {
  assert.equal(elapsed({started:null,elapsed:15,limit:60},125000),15);
  assert.equal(elapsed({started:10000,elapsed:15,limit:60},125000),60);
  assert.equal(elapsed({started:10000,elapsed:15,limit:0},125000),130);
});
test('reject malformed backups and restore valid snapshots', () => {
  const state={...fresh(),quests:[q],records:[record('delta',4)]};
  assert.ok(valid(JSON.parse(JSON.stringify(state))));
  assert.equal(valid({...state,version:2}),false);
  assert.equal(valid({...state,quests:[{...q,start:'2026-02-30'}]}),false);
  assert.equal(valid({...state,records:[record('mark',1,{item:'a'})]}),false);
});
