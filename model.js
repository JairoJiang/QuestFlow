export const minimumFocusSeconds = 30;
export const timeScale = unit => unit === '分钟' ? 60 : 1;
export const uid = () => crypto.randomUUID();
export const day = (time = Date.now()) => {
  const date = new Date(time);
  return new Date(time - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
export const fresh = () => ({ version: 1, theme: 'dark', quests: [], records: [], timer: null, xp: { focus: 1, quest: 100, milestone: 20 } });
export const elapsed = (timer, now = Date.now()) => {
  if (!timer) return 0;
  const seconds = timer.elapsed + (timer.started === null ? 0 : Math.max(0, (now - timer.started) / 1000));
  return timer.limit ? Math.min(seconds, timer.limit) : seconds;
};
export function progress(quest, records) {
  const items = records.filter(r => r.quest === quest.id);
  const done = new Set();
  for (const record of items.filter(r => r.kind === 'mark').sort((a,b) => a.date.localeCompare(b.date))) {
    if (record.value === 1) done.add(record.item);
    else done.delete(record.item);
  }
  const amount = quest.type === 'milestone'
    ? quest.items.reduce((sum, item) => sum + (done.has(item.id) ? item.weight : 0), 0)
    : Math.max(0, items.reduce((sum, r) => sum + (r.kind === 'delta' ? r.value : r.kind === 'focus' && quest.type === 'time' ? r.value / 3600 : 0), 0)) * (quest.type === 'time' ? timeScale(quest.unit) : 1);
  const total = quest.type === 'milestone' ? quest.items.reduce((sum, item) => sum + item.weight, 0) : quest.total;
  return { amount, total, done, percent: total ? Math.min(100, 100 * amount / total) : 0 };
}
export function stats(data) {
  const focus = data.records.filter(r => r.kind === 'focus').reduce((sum,r) => sum + r.value, 0);
  let xp = Math.floor(focus / 60) * data.xp.focus;
  let complete = 0;
  for (const q of data.quests) {
    const p = progress(q, data.records);
    if (p.percent === 100) { complete++; xp += data.xp.quest; }
    if (q.type === 'milestone') xp += q.items.filter(item => p.done.has(item.id)).length * data.xp.milestone;
  }
  const dates = [...new Set(data.records.filter(r => r.kind !== 'delta' ? r.value > 0 : r.value > 0).map(r => day(Date.parse(r.date))))].sort();
  const serial = v => Date.parse(v) / 86400000;
  let longest = 0, streak = 0, last;
  for (const date of dates) {
    streak = serial(date) - last === 1 ? streak + 1 : 1;
    longest = Math.max(longest, streak);
    last = serial(date);
  }
  if (serial(day()) - last > 1 || last === undefined) streak = 0;
  const level = Math.floor(xp / 100) + 1;
  return { focus, xp, complete, streak, longest, level };
}
const num = (x,min=0) => Number.isFinite(x) && x >= min && x <= 1e9;
const str = x => typeof x === 'string';
const validId = x => str(x) && /^[\w-]+$/.test(x);
const date = x => str(x) && Number.isFinite(Date.parse(x));
const calendar = x => date(x) && /^\d{4}-\d{2}-\d{2}$/.test(x) && new Date(x).toISOString().slice(0,10) === x;
const unique = xs => new Set(xs.map(x => x.id)).size === xs.length;
export function valid(data) {
  if (!data || data.version !== 1 || !['light','dark','art-deco'].includes(data.theme) || !data.xp ||
      !['focus','quest','milestone'].every(k => Number.isInteger(data.xp[k]) && num(data.xp[k]) && data.xp[k] <= 1000) ||
      !Array.isArray(data.quests) || !Array.isArray(data.records)) return false;
  const dates = data.lastQuestDates;
  if (dates !== undefined && (!dates || !calendar(dates.start) || !(dates.due === '' || calendar(dates.due) && dates.due >= dates.start))) return false;
  if (!data.quests.every(q => q && validId(q.id) && ['name','description','category','icon','unit'].every(k => str(q[k])) &&
      q.name.trim() && ['time','count','milestone'].includes(q.type) && ['active','paused','archived'].includes(q.status) &&
      ['低','中','高'].includes(q.priority) && /^#[a-f\d]{6}$/i.test(q.color) && calendar(q.start) &&
      (q.due === '' || calendar(q.due) && q.due >= q.start) && date(q.updated) && num(q.total, Number.EPSILON) &&
      Array.isArray(q.items) && q.items.every(i => i && validId(i.id) && str(i.name) && i.name.trim() && num(i.weight, Number.EPSILON)) &&
      unique(q.items) && (q.type !== 'milestone' || q.items.length)) || !unique(data.quests)) return false;
  const quests = new Map(data.quests.map(q => [q.id,q]));
  if (!data.records.every(r => {
    if (!r || !validId(r.id) || !date(r.date) || !Number.isFinite(r.value)) return false;
    const q = quests.get(r.quest);
    if (r.kind === 'focus') return (r.quest === '' || q) && num(r.value, 1);
    if (!q) return false;
    if (r.kind === 'delta') return q.type !== 'milestone' && num(Math.abs(r.value), Number.EPSILON);
    return r.kind === 'mark' && q.type === 'milestone' && q.items.some(i => i.id === r.item) && [0,1].includes(r.value);
  }) || !unique(data.records)) return false;
  const t = data.timer;
  return t === null || !!(t && validId(t.id) && !data.records.some(r => r.id === t.id) &&
    (t.quest === '' || quests.has(t.quest)) && ['up','down','pomo'].includes(t.mode) && num(t.elapsed) &&
    (t.mode === 'up' ? t.limit === 0 : num(t.limit, 60)) && (t.started === null || num(t.started / 1000) || Number.isSafeInteger(t.started) && t.started >= 0));
}
