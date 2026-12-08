export const snapshot = state => ({...state,timer:null});
export function equal(a,b) {
  if (a===b) return true;
  if (!a || !b || typeof a!=='object' || typeof b!=='object' || Array.isArray(a)!==Array.isArray(b)) return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length && keys.every(key=>Object.hasOwn(b,key)&&equal(a[key],b[key]));
}
// Only reconcile changes with a common base. Different edits to the same entity require a choice.
export function reconcile(base, local, remote, validate) {
  if(equal(local,remote))return local;
  if(equal(local,base))return remote;
  if(equal(remote,base))return local;
  const merged={};
  function choose(before,ours,theirs) {
    if(equal(ours,theirs)||equal(theirs,before))return ours;
    if(equal(ours,before))return theirs;
    throw Error('conflict');
  }
  try {
    for(const key of new Set([...Object.keys(base),...Object.keys(local),...Object.keys(remote)])) {
      if(key==='quests'||key==='records') {
        const maps=[base,local,remote].map(state=>new Map(state[key].map(item=>[item.id,item])));
        merged[key]=[...new Set(maps.flatMap(map=>[...map.keys()]))]
          .map(id=>choose(...maps.map(map=>map.get(id)))).filter(Boolean);
      } else if(key==='lastQuestDates') {
        // Form defaults are advisory; concurrent defaults must not block real data.
        const value=equal(local[key],base[key])?remote[key]:local[key];
        if(value!==undefined)merged[key]=value;
      } else {
        const value=choose(base[key],local[key],remote[key]);
        if(value!==undefined)merged[key]=value;
      }
    }
    return validate(merged)?merged:null;
  } catch {return null;}
}

// IndexedDB preserves shared references within a row. Local edits must leave the merge base untouched.
export function updateLocalState(entry,change) {
  return {...entry,state:change(structuredClone(entry.state))};
}
