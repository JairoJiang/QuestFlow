import { repository as disk } from './storage.js';
import { fresh, valid } from './model.js';
import { snapshot, equal, reconcile, updateLocalState } from './sync-model.js?v=2.0.3';
import { cloudConfig } from './cloud-config.js?v=2.0.3';

export const configured = /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(cloudConfig.url) && (
  /^sb_publishable_[\w-]+$/.test(cloudConfig.key) || (() => {
    try {
      const claims=cloudConfig.key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
      return JSON.parse(atob(claims)).role==='anon';
    } catch {return false;}
  })()
);
const identityKey='questflow-account:'+cloudConfig.url;
let account=configured?localStorage.getItem(identityKey):null;
let client, session, subscription, connecting, requestTimer;
let signal=()=>{}, statusChanged=()=>{};
let status='尚未连接';
const empty=()=>({state:fresh(),base:snapshot(fresh()),last:null,pendingMigration:null});
const accountKey=id=>'account:'+cloudConfig.url+':'+id;
const changeStatus=value=>{status=value;statusChanged();};
const requireSame=id=>{
  if(!id||id!==account||session?.user.id!==id)throw Error('账号已切换，请重试。');
};
export const repository={
  async read() {return account?(await disk.read(accountKey(account),empty)).state:disk.read();},
  async update(change) {
    const id=account;
    if(!id)return disk.update(change);
    const row=await disk.update(entry=>{
      if(account!==id)throw Error('账号已切换，请重试。');
      return updateLocalState(entry,change);
    },accountKey(id),empty);
    schedule();
    return row.state;
  }
};
export async function accountInfo() {
  const id=account;
  const row=id?await disk.read(accountKey(id),empty):null;
  return {id,email:session?.user.email||'',status,last:row?.last,configured};
}
function schedule() {
  clearTimeout(requestTimer);
  requestTimer=setTimeout(()=>void sync().catch(()=>{}),250);
}
export async function connect(onData=signal,onStatus=statusChanged) {
  signal=onData;statusChanged=onStatus;
  if(!configured)return;
  if(!connecting)connecting=(async()=>{
    const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.49.4?bundle');
    client=createClient(cloudConfig.url,cloudConfig.key);
    client.auth.onAuthStateChange((_event,next)=>setTimeout(()=>void setSession(next).catch(error=>changeStatus(error.message)),0));
    const {data,error}=await client.auth.getSession();
    if(error)throw error;
    await setSession(data.session);
  })().catch(error=>{connecting=null;throw error;});
  return connecting;
}
async function setSession(next) {
  const previous=account;
  session=next;
  account=next?.user.id??null;
  if(account)localStorage.setItem(identityKey,account);else localStorage.removeItem(identityKey);
  if(subscription && previous!==account){void client.removeChannel(subscription);subscription=null;}
  if(account&&!subscription) {
    subscription=client.channel('questflow-'+account);
    const filter={schema:'public',table:'questflow_state',filter:'user_id=eq.'+account};
    for(const event of ['INSERT','UPDATE'])subscription.on('postgres_changes',{...filter,event},schedule);
    subscription.subscribe(state=>{if(state==='SUBSCRIBED')schedule();});
  }
  if(previous!==account)signal(true);
  changeStatus(account?'等待同步':'本地模式');
  if(account)schedule();
}
const redirect = () => location.origin+location.pathname;
export async function authenticate(operation,email,password) {
  await connect();
  if(!client)throw Error('请先配置 Supabase。');
  const methods={
    login:()=>client.auth.signInWithPassword({email,password}),
    register:()=>client.auth.signUp({email,password,options:{emailRedirectTo:redirect()}}),
    reset:()=>client.auth.resetPasswordForEmail(email,{redirectTo:redirect()}),
    password:()=>client.auth.updateUser({password}),
    logout:()=>client.auth.signOut({scope:'local'})
  };
  const {data,error}=await methods[operation]();
  if(error)throw error;
  if(operation==='logout')await setSession(null);
  else if(data?.session)await setSession(data.session);
  return operation==='register'&&!data?.session?'请查收验证邮件。':operation==='reset'?'请查收密码重置邮件。':'操作成功';
}
async function fetchRow(id) {
  requireSame(id);
  const {data,error}=await client.from('questflow_state').select('revision,snapshot,updated_at').eq('user_id',id).maybeSingle();
  if(error)throw error;
  requireSame(id);
  if(data&&(!valid(data.snapshot)||data.snapshot.timer!==null))throw Error('云端数据格式无效，同步已停止。');
  return data;
}
async function commit(id,revision,state) {
  requireSame(id);
  const {data,error}=await client.rpc('questflow_commit',{expected:revision,payload:state});
  if(error)throw error;
  requireSame(id);
  return data[0];
}
function applyRemote(state,remote) {
  const timer=state.timer;
  return {...remote,timer:timer&&timer.quest&&!remote.quests.some(q=>q.id===timer.quest)?{...timer,quest:''}:timer};
}
function lock(id,work) {
  return navigator.locks.request('questflow-sync:'+accountKey(id),work);
}
export async function sync(resolution) {
  const id=account;
  if(!id)return;
  if(!session||!navigator.onLine){changeStatus('离线或需重新登录，修改保存在本机');return;}
  return lock(id,async()=>{
    try {
      requireSame(id);
      changeStatus('同步中');
      const key=accountKey(id);
      const cached=await disk.read(key,empty);
      const row=await fetchRow(id);
      const local=snapshot(cached.state);
      const remote=row?.snapshot??snapshot(fresh());
      // A resolution is valid only for the exact revisions/snapshots shown during confirmation.
      if(resolution&&(!equal(resolution.local,local)||resolution.revision!==(row?.revision??0)))throw Error('确认后数据又发生变化，请重新确认。');
      const merged=resolution?.choice==='cloud'?remote:resolution?.choice==='local'?local:reconcile(cached.base,local,remote,valid);
      if(!merged){changeStatus('检测到冲突，需选择保留版本');return;}
      const saved=equal(remote,merged)?row:await commit(id,row?.revision??0,merged);
      if(!saved&&!equal(remote,merged)){schedule();return;}
      requireSame(id);
      const updated=await disk.update(current=>{
        const currentLocal=snapshot(current.state);
        const unchanged=equal(currentLocal,local);
        const next=unchanged?merged:reconcile(local,currentLocal,merged,valid);
        return {...current,state:next?applyRemote(current.state,next):current.state,
          base:next?merged:local,last:Date.now(),
          pendingMigration:equal(current.pendingMigration,remote)?null:current.pendingMigration};
      },key,empty);
      signal(false);
      if(equal(snapshot(updated.state),merged))changeStatus('已同步');
      else {changeStatus('本机改动等待同步');schedule();}
    }catch(error){if(account===id)changeStatus('云同步失败，本机修改已保留 · '+(error.message||'请重试'));throw error;}
  });
}
export async function prepareResolution(choice) {
  const id=account;
  const row=await fetchRow(id);
  const cached=await disk.read(accountKey(id),empty);
  const backup=choice==='cloud'?cached.state:row?.snapshot??snapshot(fresh());
  await disk.update(()=>backup,'backup:'+accountKey(id));
  return {choice,revision:row?.revision??0,local:snapshot(cached.state),backup};
}
export async function migrationBackup() {
  const id=account;
  if(!id)throw Error('请先登录。');
  const local=await disk.read();
  await disk.update(()=>local,'migration-backup:'+accountKey(id));
  return local;
}
export async function migrate(local) {
  if(!valid(local))throw Error('本机源数据无法通过校验。');
  const id=account;
  return lock(id,async()=>{
    const key=accountKey(id);
    const row=await fetchRow(id);
    const payload=snapshot(local);
    if(row&&!equal(row.snapshot,payload))throw Error('云端已有不同数据，迁移已停止，两个版本均已保留。');
    await disk.update(cached=>{
      if(!equal(snapshot(cached.state),snapshot(fresh()))&&!equal(snapshot(cached.state),payload))
        throw Error('账号本机缓存已有不同数据，迁移已停止。');
      return {...cached,pendingMigration:payload};
    },key,empty);
    if(!row&&!await commit(id,0,payload))throw Error('另一设备刚写入云端，请重试以核验。');
    const verified=await fetchRow(id);
    if(!verified||!equal(verified.snapshot,payload))throw Error('迁移后的完整性校验未通过。');
    await disk.update(current=>({...current,state:equal(snapshot(current.state),snapshot(fresh()))?applyRemote(current.state,payload):current.state,
      base:payload,last:Date.now(),pendingMigration:null}),key,empty);
    signal(false);
    changeStatus('迁移完成，已核验所有同步数据');
  });
}
window.addEventListener('online',()=>{void connect().then(schedule).catch(()=>{});});
window.addEventListener('focus',()=>{if(account)schedule();});
setInterval(()=>{if(account&&navigator.onLine)schedule();},30000);
