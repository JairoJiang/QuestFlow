import { day, uid, elapsed, progress, stats, valid, timeScale, minimumFocusSeconds } from './model.js';
import { repository, connect, accountInfo, authenticate, sync, migrationBackup, migrate, prepareResolution } from './cloud.js?v=2.0.3';
const $ = s => document.querySelector(s);
const html = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = n => Number(n.toFixed(3)).toLocaleString('zh-CN');
const minutes = seconds => Math.round(seconds / 60).toLocaleString('zh-CN');
const priorities = [['高','P1'],['中','P2'],['低','P3']];
const units = ['项','分钟','页码','章','次'];
const iso = () => new Date().toISOString();
const types = { time:'时间',count:'数量',milestone:'里程碑' };
const states = {active:'进行中',paused:'已暂停',archived:'已归档'};
const pages = {dashboard:['◈','总览','DASHBOARD'],quests:['◇','目标','QUESTS'],focus:['◷','专注','FOCUS'],growth:['✧','成长','GROWTH'],analytics:['▥','分析','ANALYTICS']};
const main = $('#main'), modal = $('#modal');
let data, filter = 'active', range = 7, goal = '', category = '', toastTimeout;
function notify(message) { $('#toast').textContent = message; clearTimeout(toastTimeout); toastTimeout = setTimeout(() => $('#toast').textContent = '',3200); }
const channel = new BroadcastChannel('questflow');
channel.onmessage = async () => { data = await repository.read(); render(); };
async function save(change, message = '已保存') {
  try {
    let before;
    data = await repository.update(d => {
      before = stats(d);
      const next = change(d) ?? d;
      if (!valid(next)) throw Error('无法保存：请检查目标总量、日期、里程碑和关联记录。');
      return next;
    });
    channel.postMessage('update');
    const after = stats(data);
    render();
    if (after.level > before.level) notify('✧ 升至 Lv. ' + after.level);
    else if (after.complete > before.complete) notify('✧ 目标已完成');
    else if (message) notify(message);
    return true;
  } catch (error) {
    const message=error.message||'保存失败，请检查浏览器存储权限。';
    const form=modal.open?modal.querySelector('[data-form=quest]'):null;
    if(form) {
      let alert=form.querySelector('[role=alert]');
      if(!alert){alert=document.createElement('p');alert.setAttribute('role','alert');form.querySelector('.dialog-actions').before(alert);}
      alert.textContent=message;
      alert.scrollIntoView({block:'nearest'});
    } else notify(message);
    return false;
  }
}
const activePage = () => Object.hasOwn(pages,location.hash.slice(1)) ? location.hash.slice(1) : 'dashboard';
const action = (name,label,id='',extra='') => '<button type="button" data-action="'+name+'" data-id="'+html(id)+'" '+extra+'>'+label+'</button>';
const bar = (percent, cls='') => '<div class="track '+cls+'" role="progressbar" aria-label="完成度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+percent.toFixed(2)+'"><span style="width:'+percent+'%"></span></div>';
const empty = (title, desc, button='') => '<div class="empty"><i>◇</i><strong>'+title+'</strong><p>'+desc+'</p>'+button+'</div>';
const options = (list, selected) => list.map(([id,name]) => '<option value="'+html(id)+'" '+(id===selected?'selected':'')+'>'+html(name)+'</option>').join('');
const questOptions = (selected='', all=false) => options([['','无关联'],...data.quests.filter(q=>all||q.status==='active'||q.id===selected).map(q=>[q.id,q.name])],selected);
function heading(page,title,description,buttons='') {
  return '<header><div><div class="eyebrow">QUESTFLOW / '+pages[page][2]+'</div><h1>'+title+'</h1><p>'+description+'</p></div><div class="actions">'+buttons+action('account','账号与云同步')+action('settings','⚙','','class="icon-btn" aria-label="设置与备份"')+'</div></header>';
}
function card(q) {
  const p = progress(q,data.records);
  const unit = q.unit;
  const latest = Math.max(Date.parse(q.updated),...data.records.filter(r=>r.quest===q.id).map(r=>Date.parse(r.date)));
  const left = Math.round((Date.parse(q.due)-Date.parse(day()))/86400000);
  const deadline = q.due ? html(q.due)+' · '+(left<0?'逾期 '+(-left)+' 天':left===0?'今天截止':'剩 '+left+' 天') : '无截止日期';
  return '<article class="quest panel"><div class="quest-top"><span class="quest-icon" style="--accent:'+q.color+'">'+html(q.icon)+'</span><div><h3>'+html(q.name)+' <select class="priority-badge" data-priority="'+q.id+'" data-level="'+q.priority+'" aria-label="修改 '+html(q.name)+' 的优先级">'+options(priorities,q.priority)+'</select></h3><small>'+html(q.category)+' · '+types[q.type]+'</small></div>'+action('edit','⋯',q.id,'class="icon-btn" aria-label="编辑目标"')+'</div>'+
    (q.description?'<p class="description">'+html(q.description)+'</p>':'')+
    '<div class="progress-head"><strong>'+p.percent.toFixed(2)+'<sup>%</sup></strong><span>'+fmt(p.amount)+' / '+fmt(p.total)+' '+html(unit)+'</span></div>'+bar(p.percent)+
    '<div class="quest-meta"><span>剩余 '+fmt(Math.max(0,p.total-p.amount))+' '+html(unit)+'</span><span>'+deadline+'</span></div>'+
    (q.type==='milestone'?'<div class="items">'+q.items.map(i=>'<label><input type="checkbox" data-mark="'+q.id+'" data-item="'+i.id+'" '+(p.done.has(i.id)?'checked':'')+' '+(q.status==='active'?'':'disabled')+'>'+html(i.name)+' <small>×'+fmt(i.weight)+'</small></label>').join('')+'</div>':'')+
    '<footer><small>'+day(latest)+' 更新 · '+(p.percent===100?'已完成':states[q.status])+'</small><div class="actions">'+(q.type!=='milestone'&&q.status==='active'?action('minus','−',q.id,'aria-label="减少进度"')+action('plus','＋',q.id,'aria-label="增加进度"'):'')+'</div></footer></article>';
}
function chart(records, days, mode='day') {
  const count = mode==='day'?days: mode==='week'?Math.ceil(days/7):Math.ceil(days/30);
  const buckets = new Map();
  for(let i=count-1;i>=0;i--) {
    const date=new Date();
    if(mode==='month') date.setMonth(date.getMonth()-i,1); else date.setDate(date.getDate()-i*(mode==='week'?7:1));
    const key=day(+date), label=mode==='month'?key.slice(0,7):key;
    buckets.set(label,0);
  }
  const keys=[...buckets.keys()];
  for (const r of records.filter(r=>r.kind==='focus')) {
    const date=day(Date.parse(r.date));
    const key=mode==='month'?date.slice(0,7):mode==='week'?keys.findLast(k=>k<=date):date;
    if(buckets.has(key)) buckets.set(key,buckets.get(key)+r.value/60);
  }
  const max=Math.max(1,...buckets.values());
  return '<div class="chart" aria-label="专注时间图表">'+[...buckets].map(([date,value],i)=>'<div class="chart-col" title="'+date+' · '+minutes(value*60)+' 分钟"><div class="column"><span style="height:'+Math.max(value?3:1,value/max*100)+'%"></span></div><small>'+((count<=8||i%Math.ceil(count/7)===0)?date.slice(mode==='month'?2:5):'')+'</small></div>').join('')+'</div>';
}
function levelPanel(s) {
  return '<section class="level panel"><div class="level-content"><div class="eyebrow">✧　成长等级</div><div class="level-number">Lv. '+s.level+'</div><div class="level-meta"><strong>'+fmt(s.xp)+' 累计 XP</strong><span>距离下一级 '+(100-s.xp%100)+' XP</span></div>'+bar(s.xp%100,'gold')+'</div><div class="crest" aria-hidden="true"><span>✧</span></div></section>';
}
const metric = (icon,name,value,note) => '<div class="panel metric"><span>'+icon+'　'+name+'</span><strong>'+value+'</strong><small>'+note+'</small></div>';
function dashboard(s) {
  const today = data.records.filter(r=>day(Date.parse(r.date))===day());
  const current = data.quests.filter(q=>q.status==='active'&&progress(q,data.records).percent<100);
  return heading('dashboard','成长总览','查看目标进度、今日投入与成长记录。',action('new','＋ 新建目标','','class="primary"'))+
    '<div class="hero">'+levelPanel(s)+'<section class="panel today"><div class="eyebrow">◷　今日专注</div><strong>'+minutes(today.filter(r=>r.kind==='focus').reduce((n,r)=>n+r.value,0))+' <small>分钟</small></strong><a class="button" href="#focus">开始专注</a></section></div>'+
    '<div class="metrics">'+metric('◇','进行中',current.length,'活跃目标')+metric('✓','已完成',s.complete,'达成目标')+metric('◷','累计专注',minutes(s.focus)+' 分钟','所有专注记录')+metric('✦','连续活跃',s.streak+' 天','今日正向记录 '+today.filter(r=>r.value>0).length+' 条')+'</div>'+
    '<div class="section-head"><h2>进行中的目标</h2><a href="#quests">全部目标</a></div>'+
    (current.length?'<div class="grid">'+current.map(card).join('')+'</div>':empty('建立你的第一个成长目标','设定一项可衡量的目标，记录每一次进展。',action('new','＋ 新建目标','','class="primary"')))+
    '<div class="section-head"><h2>近 7 天专注</h2><a href="#analytics">查看分析</a></div><section class="panel chart-panel">'+chart(data.records,7)+'</section>';
}
function quests() {
  const tabs=[['active','进行中'],['complete','已完成'],['paused','已暂停'],['archived','已归档'],['all','全部']];
  const list=data.quests.filter(q=>{const done=progress(q,data.records).percent===100; return filter==='all'||(filter==='complete'?done:q.status===filter && (filter!=='active'||!done));});
  return heading('quests','目标管理','创建目标，量化进度，追踪每一次达成。',action('new','＋ 新建目标','','class="primary"'))+
    '<div class="tabs">'+tabs.map(([id,name])=>action('filter',name,id,'aria-pressed="'+(filter===id)+'"')).join('')+'</div>'+
    (list.length?'<div class="grid">'+list.map(card).join('')+'</div>':empty('这里还没有目标','创建新的目标，或切换筛选查看其他目标。',action('new','＋ 新建目标','','class="primary"')));
}
function history(records) {
  const rows=[...records].sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));
  if(!rows.length) return empty('暂无记录','开始专注或更新目标后，记录会显示在这里。');
  return '<div class="panel history">'+rows.map(r=>{
    const q=data.quests.find(q=>q.id===r.quest);
    const title=r.kind==='focus'?'专注':r.kind==='delta'?'进度调整':(r.value?'完成里程碑':'撤销里程碑');
    const value=r.kind==='focus'?minutes(r.value)+' 分钟':r.kind==='delta'?(r.value>0?'+':'')+fmt(r.value*(q.type==='time'?timeScale(q.unit):1))+' '+html(q.unit):html(q.items.find(i=>i.id===r.item)?.name);
    return '<div class="history-row"><div><strong>'+title+' · '+html(q?.name||'无关联')+'</strong><small>'+html(new Date(r.date).toLocaleString('zh-CN'))+'</small></div><span>'+value+'</span>'+action('record','编辑',r.id)+'</div>';
  }).join('')+'</div>';
}
function focus() {
  const t=data.timer;
  return heading('focus','专注计时','把投入的时间记录下来。',action('manual','＋ 手动补录'))+
    '<section class="panel timer"><div class="eyebrow">◷　专注计时器</div>'+
    (t?'<div class="timer-mode">'+({up:'正向计时',down:'倒计时',pomo:'番茄钟'}[t.mode])+' · '+html(data.quests.find(q=>q.id===t.quest)?.name||'无关联')+'</div>':'<form id="timer-form"><label>计时模式<select name="mode">'+options([['up','正向计时'],['down','倒计时'],['pomo','番茄钟']],'up')+'</select></label><label hidden>分钟<input type="number" name="minutes" min="1" max="1440" value="25" required></label><label>关联目标<select name="quest">'+questOptions()+'</select></label></form>')+
    '<div id="clock">00:00</div><div class="actions timer-actions">'+(t?action('pause',t.started===null?'继续':'暂停',t.id)+action('finish','结束并保存',t.id,'class="primary"'):'<button class="primary" type="submit" form="timer-form">开始计时</button>')+'</div>'+
    '<small id="timer-note">'+(t?.mode==='pomo'?'专注结束后可开启 5 分钟休息。':'至少 30 秒才会保存。关联到时间型目标时会自动累计进度。')+'</small></section>'+
    '<div class="section-head"><h2>专注记录</h2></div>'+history(data.records.filter(r=>r.kind==='focus'));
}
function growth(s) {
  return heading('growth','成长档案','用真实的专注与目标完成积累经验。',action('settings','经验规则'))+levelPanel(s)+
    '<div class="metrics growth-metrics">'+metric('✦','连续活跃',s.streak+' 天','今天或昨天仍有正向记录')+metric('✧','最长连续活跃',s.longest+' 天','历史最长纪录')+metric('✓','已完成目标',s.complete,'当前进度达到 100%')+'</div>'+
    '<div class="section-head"><h2>如何获得经验</h2></div><section class="panel rules"><p>每累计 1 分钟专注　<strong>+'+data.xp.focus+' XP</strong></p><p>每完成 1 个里程碑　<strong>+'+data.xp.milestone+' XP</strong></p><p>每达成 1 项目标　<strong>+'+data.xp.quest+' XP</strong></p><p>每 100 XP 升一级。经验随当前记录重算。</p></section>';
}
function analytics() {
  const cutoff=new Date(); cutoff.setDate(cutoff.getDate()-(range-1));
  const records=data.records.filter(r=>day(Date.parse(r.date))>=day(+cutoff)&&day(Date.parse(r.date))<=day()&&(!goal||r.quest===goal)&&(!category||data.quests.find(q=>q.id===r.quest)?.category===category));
  return heading('analytics','数据分析','查看专注趋势与历史进度记录。')+
    '<div class="filters"><label>时间范围<select data-filter="range">'+options([['7','近 7 天'],['28','近 4 周'],['360','近 12 个月']],String(range))+'</select></label><label>目标<select data-filter="goal">'+options([['','全部目标'],...data.quests.map(q=>[q.id,q.name])],goal)+'</select></label><label>分类<select data-filter="category">'+options([['','全部分类'],...[...new Set(data.quests.map(q=>q.category))].map(c=>[c,c])],category)+'</select></label></div>'+
    '<div class="section-head"><h2>专注趋势</h2><small>分钟</small></div><section class="panel chart-panel">'+chart(records,range,range===7?'day':range===28?'week':'month')+'</section><div class="section-head"><h2>历史记录</h2></div>'+history(records);
}
function render() {
  const page=activePage();
  const s=stats(data);
  document.documentElement.dataset.theme=data.theme;
  $('nav').innerHTML=Object.entries(pages).map(([id,p])=>'<a href="#'+id+'" '+(id===page?'aria-current="page"':'')+'><i>'+p[0]+'</i><span>'+p[1]+'<small>'+p[2]+'</small></span></a>').join('');
  main.innerHTML=({dashboard:()=>dashboard(s),quests,focus,growth:()=>growth(s),analytics}[page])();
  tick();
}
function show(title,content) {
  modal.innerHTML='<div class="dialog-head"><h2>'+title+'</h2>'+action('close','×','','aria-label="关闭" class="icon-btn"')+'</div>'+content;
  if(!modal.open) modal.showModal();
}
const field = (name,label,value='',attrs='',type='text') => '<label>'+label+'<input name="'+name+'" type="'+type+'" value="'+html(value)+'" '+attrs+'></label>';
function itemRow(item={name:'',weight:1,id:''}) {
  return '<div class="item-row" data-item-id="'+item.id+'">'+field('itemName','名称',item.name,'required maxlength="100"')+field('itemWeight','权重',item.weight,'required min="0.01" max="1000000" step="0.01"','number')+action('remove-item','×','','aria-label="移除里程碑"')+'</div>';
}
function questForm(q) {
  const categories = [...new Set(['个人成长','学习','工作','健康','运动','阅读','生活','兴趣',...data.quests.map(quest=>quest.category),...(q?[q.category]:[])])];
  const icons = [['◇','默认'],['📓','日记本'],['⚽','足球'],['🌍','地球'],['🌐','地球仪'],['📚','书籍'],['🎧','耳机'],['✍️','写作'],['🎨','画板'],['💻','电脑'],['🎯','靶心'],['🏃','跑步'],['🌱','幼苗'],['🧭','指南针'],['🎵','音乐'],['⭐','星星']];
  if(q&&!icons.some(([icon])=>icon===q.icon))icons.push([q.icon,'现有图标']);
  const dates = q ?? data.lastQuestDates ?? data.quests.at(-1) ?? {start:day(),due:''};
  show(q?'编辑目标':'新建目标','<form data-form="quest" data-id="'+(q?.id||'')+'">'+
    field('name','目标名称',q?.name,'required maxlength="100"')+'<label>描述<textarea name="description" maxlength="800">'+html(q?.description)+'</textarea></label>'+
    '<div class="form-grid">'+'<label>分类<select name="category">'+options([...categories.map(c=>[c,c]),['','自定义分类']],q?.category??'个人成长')+'</select></label><label id="custom-category" hidden>自定义分类<input name="customCategory" maxlength="40" required></label>'+
    '<label>类型<select name="type" '+(q?'disabled':'')+'>'+options(Object.entries(types),q?.type||'count')+'</select></label>'+
    '<label>图标<select name="icon">'+options(icons.map(([icon,name])=>[icon,icon+' '+name]),q?.icon??'◇')+'</select></label>'+field('color','主题色',q?.color??'#73aa99','','color')+
    field('start','开始日期',dates.start,'required','date')+field('due','截止日期',dates.due,'','date')+
    '<label>优先级<select name="priority">'+options(priorities,q?.priority||'中')+'</select></label>'+
    '<label>状态<select name="status">'+options(Object.entries(states),q?.status||'active')+'</select></label></div>'+
    '<div id="numbers" class="form-grid">'+field('total','目标总量',q?.total??10,'min="0.001" max="1000000" step="any"','number')+'<label id="count-unit">计量单位<select name="countUnit">'+options([...units.map(unit=>[unit,unit]),['','自定义']],q?.type==='count'?(units.includes(q.unit)?q.unit:''):'项')+'</select></label><label id="custom-unit" hidden>自定义单位<input name="customUnit" maxlength="20" value="'+html(q?.type==='count'&&!units.includes(q.unit)?q.unit:'')+'" required></label><label id="time-unit">计量单位<select name="timeUnit" data-previous="'+(q?.unit==='分钟'?'分钟':'小时')+'">'+options([['小时','小时'],['分钟','分钟']],q?.unit==='分钟'?'分钟':'小时')+'</select></label>'+(!q?field('initial','当前完成量',0,'min="0" max="1000000" step="any"','number'):'')+'</div>'+
    '<div id="milestones"><h3>里程碑</h3><div id="item-rows">'+(q?.items.length?q.items.map(itemRow).join(''):itemRow())+'</div>'+action('add-item','＋ 添加里程碑')+'</div>'+
    '<div class="dialog-actions">'+(q?action('delete-quest','删除目标',q.id,'class="danger"'):'')+'<button class="primary">保存目标</button></div></form>');
  updateQuestForm();
}
const formUnit = name => modal.querySelector('[name='+name+']');
function updateQuestForm() {
  const type=modal.querySelector('[name=type]').value;
  const customCategory=!formUnit('category').value;
  $('#custom-category').hidden=!customCategory;
  formUnit('customCategory').disabled=!customCategory;
  const numbers=$('#numbers'), milestones=$('#milestones');
  numbers.hidden=type==='milestone'; milestones.hidden=type!=='milestone';
  numbers.querySelectorAll('input').forEach(el=>el.disabled=numbers.hidden);
  numbers.querySelector('[name=total]').required=!numbers.hidden;
  $('#count-unit').hidden=type!=='count';
  $('#time-unit').hidden=type!=='time';
  formUnit('countUnit').disabled=type!=='count';
  const custom=type==='count'&&!formUnit('countUnit').value;
  $('#custom-unit').hidden=!custom;
  formUnit('customUnit').disabled=!custom;
  formUnit('timeUnit').disabled=type!=='time';
  milestones.querySelectorAll('input').forEach(el=>el.disabled=milestones.hidden);
}
function recordForm(r,kind='focus',q,sign=1) {
  kind=r?.kind ?? kind;
  const local=r?new Date(Date.parse(r.date)-new Date(r.date).getTimezoneOffset()*60000).toISOString().slice(0,19):day()+'T'+new Date().toTimeString().slice(0,8);
  const linked=q??data.quests.find(x=>x.id===r?.quest);
  const scale=linked?.type==='time'?timeScale(linked.unit):1;
  const value=r?(kind==='focus'?r.value/60:kind==='delta'?r.value*scale:r.value):kind==='focus'?25:1;
  show(r?'编辑历史记录':kind==='focus'?'补录专注':sign===1?'增加进度':'减少进度','<form data-form="record" data-id="'+(r?.id||'')+'" data-kind="'+kind+'" data-quest="'+(q?.id||r?.quest||'')+'" data-sign="'+sign+'">'+
    field('date','记录时间',local,'required step="1"','datetime-local')+
    (kind==='focus'?'<label>关联目标<select name="quest">'+questOptions(r?.quest||'',true)+'</select></label>':'')+
    (kind==='mark'?'<label>状态<select name="value">'+options([['1','完成'],['0','撤销']],String(value))+'</select></label>':
    field('value',kind==='focus'?'时长（分钟）':'调整量（'+html(q?.unit||data.quests.find(x=>x.id===r?.quest)?.unit)+'）',value,'required step="any" max="1000000" '+(kind==='focus'?'min="'+(r&&r.value<minimumFocusSeconds?r.value/60:minimumFocusSeconds/60)+'"':r?'':'min="0.001"'),'number'))+
    '<div class="dialog-actions">'+(r?action('delete-record','删除记录',r.id,'class="danger"'):'')+'<button class="primary">保存记录</button></div></form>');
}
function download(state,prefix='questflow') {
  const url=URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:'application/json'}));
  const link=document.createElement('a'); link.href=url; link.download=prefix+'-'+day()+'.json'; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function accountPanel() {
  const info=await accountInfo();
  const status='<small>QuestFlow 2.0.3</small><p id="cloud-status" role="status">'+html(info.status)+'</p><p id="cloud-last">'+(info.last?'最近同步 '+html(new Date(info.last).toLocaleString('zh-CN')):'')+'</p>';
  const auth='<form data-form="auth">'+field('email','邮箱',info.email,'required autocomplete="email"','email')+field('password','密码','','minlength="6" autocomplete="current-password"','password')+'<div class="actions"><button name="op" value="login" class="primary">登录</button><button name="op" value="register">注册</button><button name="op" value="reset">发送密码重置邮件</button></div></form>';
  show('账号与云同步',status+(!info.configured?'<p>当前为本地模式。配置 cloud-config.js 后即可注册和登录。</p>':info.id?'<p>'+html(info.email||'本机有账号缓存')+'</p><div class="actions">'+action('cloud-sync','立即同步')+action('cloud-migrate','迁移此浏览器的本地数据')+action('cloud-logout','退出登录')+action('settings','备份与恢复')+'</div><hr><form data-form="auth">'+field('password','新密码','','required minlength="6" autocomplete="new-password"','password')+'<button name="op" value="password">更新密码</button></form><hr><p>出现同步冲突时，可选择保留的版本。</p><div class="actions">'+action('cloud-resolve','保留云端版本','cloud')+action('cloud-resolve','上传本机版本','local')+'</div>':auth));
}
async function cloudAction(work) {
  try { await work(); } catch(error) { notify(error.message||'云端操作失败。'); }
}
function settings() {
  show('设置与备份','<div class="actions">'+action('account','账号与云同步')+'</div><form data-form="settings"><label>外观<select name="theme">'+options([['dark','深色'],['light','浅色'],['art-deco','装饰艺术主义风格']],data.theme)+'</select></label><div class="form-grid">'+field('focus','每分钟专注 XP',data.xp.focus,'required min="0" max="1000"','number')+field('quest','完成目标 XP',data.xp.quest,'required min="0" max="1000"','number')+field('milestone','每个里程碑 XP',data.xp.milestone,'required min="0" max="1000"','number')+'</div><button class="primary">保存设置</button></form><hr><p>导入会替换当前数据。恢复前可先导出备份。</p><div class="actions">'+action('export','导出 JSON')+action('import','导入 JSON')+'</div><input hidden type="file" id="backup" accept=".json,application/json">');
}
let finishing=false, restUntil=0;
function tick() {
  const t=data?.timer, clock=$('#clock');
  if (t?.limit && elapsed(t)>=t.limit && !finishing) { void finish(t.id,true); }
  if(!clock) return;
  const rest=Math.max(0,Math.ceil((restUntil-Date.now())/1000));
  const idleLimit=Number($('#timer-form [name=minutes]')?.value||0)*60;
  const idleMode=$('#timer-form [name=mode]')?.value;
  const seconds=t?(t.limit?Math.ceil(t.limit-elapsed(t)):Math.floor(elapsed(t))):rest||(idleMode&&idleMode!=='up'?idleLimit:0);
  const m=Math.floor(seconds/60);
  clock.textContent=(rest&&!t?'休息 ':'')+String(m).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
}
async function finish(id,auto=false) {
  if(finishing) return;
  finishing=true;
  let pomo=false, seconds=0, stale=true;
  const saved=await save(d=>{
    const t=d.timer;
    if(!t||t.id!==id)return;
    stale=false;
    seconds=Math.floor(elapsed(t));
    pomo=auto&&t.mode==='pomo';
    if(seconds>=minimumFocusSeconds&&!d.records.some(r=>r.id===id)) {
      const end=auto&&t.started!==null?Math.min(Date.now(),t.started+(t.limit-t.elapsed)*1000):Date.now();
      d.records.push({id,kind:'focus',quest:t.quest,value:seconds,date:new Date(end).toISOString()});
    }
    d.timer=null;
  },'');
  if(saved&&!stale) notify(seconds>=minimumFocusSeconds?'专注记录已保存':'本次专注不足 30 秒，未计入记录');
  if(saved&&pomo) { restUntil=Date.now()+300000; tick(); notify('番茄钟已保存，开始 5 分钟休息'); }
  finishing=false;
}
document.addEventListener('click',async e=>{
  const button=e.target.closest('[data-action]');
  if(!button||!data)return;
  const {action:name,id}=button.dataset;
  const q=data.quests.find(x=>x.id===id);
  switch(name) {
    case 'new':questForm();break;
    case 'edit':if(q)questForm(q);break;
    case 'close':modal.close();break;
    case 'settings':settings();break;
    case 'account':await accountPanel();break;
    case 'cloud-sync':await cloudAction(()=>sync());break;
    case 'cloud-logout':await cloudAction(async()=>{await authenticate('logout');await accountPanel();});break;
    case 'cloud-migrate':await cloudAction(async()=>{
      if(!confirm('备份旧版本地数据并尝试迁移？云端已有不同数据时会停止。'))return;
      const local=await migrationBackup();
      download(local,'questflow-before-migration');
      await migrate(local);
    });break;
    case 'cloud-resolve':await cloudAction(async()=>{
      if(!confirm(id==='cloud'?'备份本机版本后，用云端版本替换账号缓存？':'备份当前云端版本后，用本机版本替换云端数据？'))return;
      const resolution=await prepareResolution(id);
      download(resolution.backup,'questflow-before-conflict-resolution');
      await sync(resolution);
    });break;
    case 'filter':filter=id;render();break;
    case 'plus':case 'minus':if(q)recordForm(null,'delta',q,name==='plus'?1:-1);break;
    case 'manual':recordForm(null);break;
    case 'record':{const r=data.records.find(x=>x.id===id);if(r)recordForm(r);break;}
    case 'add-item':$('#item-rows').insertAdjacentHTML('beforeend',itemRow());break;
    case 'remove-item':button.closest('.item-row').remove();break;
    case 'delete-quest':
      if(confirm('删除目标及其进度记录？已投入的专注时间会保留。') && await save(d=>{
        d.quests=d.quests.filter(x=>x.id!==id);
        d.records=d.records.filter(r=>r.quest!==id||r.kind==='focus').map(r=>r.quest===id?{...r,quest:''}:r);
        if(d.timer?.quest===id)d.timer.quest='';
      })) { if(goal===id)goal='';modal.close();render(); }
      break;
    case 'delete-record':if(confirm('删除这条记录并重新计算进度与经验？')&&await save(d=>{d.records=d.records.filter(r=>r.id!==id);}))modal.close();break;
    case 'pause':await save(d=>{
      const t=d.timer;if(t?.id!==id)return;
      if(t.started===null)t.started=Date.now();
      else {t.elapsed=elapsed(t);t.started=null;}
    },'');break;
    case 'finish':await finish(id);break;
    case 'import':$('#backup').click();break;
    case 'export':{
      const url=URL.createObjectURL(new Blob([JSON.stringify(await repository.read(),null,2)],{type:'application/json'}));
      const link=document.createElement('a');link.href=url;link.download='questflow-'+day()+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);break;
    }
  }
});
$('#settings').onclick=()=>data&&settings();
document.addEventListener('change',async e=>{
  const target=e.target;
  if(target.matches('[data-mark]')) {
    await save(d=>{d.records.push({id:uid(),kind:'mark',quest:target.dataset.mark,item:target.dataset.item,value:+target.checked,date:iso()});});
    render();
  }
  if(target.matches('[data-filter]')) {
    if(target.dataset.filter==='range')range=Number(target.value);
    if(target.dataset.filter==='goal')goal=target.value;
    if(target.dataset.filter==='category')category=target.value;
    render();
  }
  if(target.matches('[data-priority]')) {
    await save(d=>{
      const quest=d.quests.find(q=>q.id===target.dataset.priority);
      if(quest){quest.priority=target.value;quest.updated=iso();}
    });
    render();
    document.querySelector('[data-priority='+CSS.escape(target.dataset.priority)+']')?.focus();
  }
  if(target.matches('[data-form=quest] [name=type], [data-form=quest] [name=countUnit], [data-form=quest] [name=category]'))updateQuestForm();
  if(target.matches('[data-form=quest] [name=timeUnit]')) {
    const ratio=timeScale(target.value)/timeScale(target.dataset.previous);
    for(const name of ['total','initial']) {
      const input=target.form.elements[name];
      if(input?.value)input.value=Number((Number(input.value)*ratio).toPrecision(12));
    }
    target.dataset.previous=target.value;
  }
  if(target.matches('#timer-form [name=mode]')) {
    const minutes=target.form.elements.minutes;
    minutes.closest('label').hidden=target.value!=='down';
    minutes.readOnly=target.value==='pomo';
    if(target.value==='pomo')minutes.value=25;
    tick();
  }
  if(target.id==='backup'&&target.files[0]) {
    try {
      const next=JSON.parse(await target.files[0].text());
      if(!valid(next))throw Error('备份格式无效或版本不受支持。');
      if(confirm('使用此备份替换当前全部数据？')&&await save(()=>next,'备份已恢复'))modal.close();
    }catch(error){notify(error.message);}
    target.value='';
  }
});
document.addEventListener('submit',async e=>{
  e.preventDefault();
  const form=e.target, f=new FormData(form);
  const str=k=>String(f.get(k)??'').trim();
  const number=k=>Number(f.get(k));
  const {id,kind,quest,sign}=form.dataset;
  if(form.dataset.form==='auth') {
    await cloudAction(async()=>{
      const operation=e.submitter?.value||'login';
      if(['login','register'].includes(operation)&&str('password').length<6)throw Error('密码至少需要 6 个字符。');
      notify(await authenticate(operation,str('email'),str('password')));
      if(operation==='login'||operation==='password')await accountPanel();
    });
    return;
  }
  if(form.id==='timer-form') {
    restUntil=0;
    await save(d=>{
      if(d.timer)return;
      const mode=str('mode');
      d.timer={id:uid(),quest:str('quest'),mode,limit:mode==='up'?0:mode==='pomo'?1500:number('minutes')*60,elapsed:0,started:Date.now()};
    },'');return;
  }
  let ok=false;
  if(form.dataset.form==='quest') {
    const old=data.quests.find(q=>q.id===id);
    const type=old?.type||str('type');
    const items=type==='milestone'?[...form.querySelectorAll('.item-row')].map(row=>({id:row.dataset.itemId||uid(),name:row.querySelector('[name=itemName]').value.trim(),weight:Number(row.querySelector('[name=itemWeight]').value)})):[];
    if(old?.items.some(i=>!items.some(x=>x.id===i.id)&&data.records.some(r=>r.item===i.id))&&!confirm('移除里程碑会同时删除对应的历史记录。继续？'))return;
    const q={id:id||uid(),type,items,name:str('name'),description:str('description'),category:str('category')||str('customCategory'),icon:str('icon'),color:str('color'),start:str('start'),due:str('due'),priority:str('priority'),status:str('status'),total:type==='milestone'?1:number('total'),unit:type==='time'?str('timeUnit'):type==='milestone'?'权重':(str('countUnit')||str('customUnit')),updated:iso()};
    ok=await save(d=>{
      if(q.due&&q.due<q.start)throw Error('截止日期不能早于开始日期。');
      if(id&&!d.quests.some(x=>x.id===id))throw Error('该目标已删除。');
      if(id)d.quests=d.quests.map(x=>x.id===id?q:x); else {
        if(!q.category)throw Error('请输入分类名称。');
        d.quests.push(q);
        d.lastQuestDates={start:q.start,due:q.due};
      }
      d.records=d.records.filter(r=>r.quest!==q.id||r.kind!=='mark'||items.some(i=>i.id===r.item));
      if(!id&&type!=='milestone'&&number('initial')>0)d.records.push({id:uid(),kind:'delta',quest:q.id,value:number('initial')/(type==='time'?timeScale(q.unit):1),date:iso()});
    }, '目标已保存到本机');
    if(ok&&!id){
      const complete=progress(q,data.records).percent===100;
      if(activePage()==='quests'||q.status!=='active'||complete){
        filter=complete?'complete':q.status;
        location.hash='quests';render();
      }
    }
  }
  if(form.dataset.form==='record') ok=await save(d=>{
    const old=d.records.find(r=>r.id===id);
    if(id&&!old)throw Error('该记录已删除。');
    const when=Date.parse(str('date'));
    if(!Number.isFinite(when)||when>Date.now())throw Error('记录时间必须小于或等于当前时间。');
    const linked=d.quests.find(q=>q.id===quest);
    const scale=linked?.type==='time'?timeScale(linked.unit):1;
    const value=kind==='focus'?Math.round(number('value')*60):kind==='delta'?number('value')*(id?1:Number(sign))/scale:number('value');
    if(kind==='focus'&&number('value')*60<minimumFocusSeconds&&value!==old?.value)throw Error('专注时长至少需要 30 秒。');
    const r={...old,id:id||uid(),kind,quest:kind==='focus'?str('quest'):quest,value,date:new Date(when).toISOString()};
    if(id)d.records=d.records.map(x=>x.id===id?r:x);else d.records.push(r);
  });
  if(form.dataset.form==='settings')ok=await save(d=>{d.theme=str('theme');d.xp={focus:number('focus'),quest:number('quest'),milestone:number('milestone')};});
  if(ok)modal.close();
});
window.addEventListener('hashchange',()=>{if(data){render();window.scrollTo(0,0);}});
try {
  data=await repository.read();
  render();
  setInterval(tick,250);
  void connect(async switched=>{
    if(switched&&modal.open)modal.close();
    data=await repository.read(); render();
    channel.postMessage('update');
  },async()=>{
    const info=await accountInfo();
    if($('#cloud-status'))$('#cloud-status').textContent=info.status;
    if($('#cloud-last'))$('#cloud-last').textContent=info.last?'最近同步 '+new Date(info.last).toLocaleString('zh-CN'):'';
  }).catch(()=>{});
  navigator.serviceWorker?.register('./sw.js').catch(()=>{});
} catch(error) {
  main.textContent='无法读取本地数据：'+error.message;
}


