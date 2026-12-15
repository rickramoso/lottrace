export type Problem = 'UNAVAILABLE'|'INVALID_RECORD'|'TRANSIENT'|'RATE_LIMIT'|'LIMIT'|'CONSENT_REQUIRED'|'UNSTABLE'|'CYCLE'
type Failure = {error:Problem}
export type Lot = { key:string; labels:string[]; updated:string }
export type Reader = (key:string, signal:AbortSignal)=>Promise<Lot|Failure>
export type NodeInfo = {key:string; parents:string[]; hold:boolean; invalid:boolean; updated:string}
export type Summary = {
  schemaVersion:1; status:'HOLD'|'NO_HOLD_FOUND'|'UNKNOWN'; coverage:'PARTIAL'|'COMPLETE'
  readCount:number; holdCount:number; paths:string[][]; pathsTruncated:boolean
  reasons:Problem[]; checkedAt:string
}
export type Inspection = {summary:Summary; graph:NodeInfo[]}
export const validKey=(v:unknown): v is string=>typeof v==='string' && /^[A-Z][A-Z0-9]{1,9}-[1-9][0-9]{0,9}$/.test(v)
function validDate(value:string){
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/.test(value)||!Number.isFinite(Date.parse(value)))return false
  const day=value.slice(0,10)
  return new Date(day+'T00:00:00Z').toISOString().startsWith(day)
}
function interpret(row:Lot, project:string):NodeInfo {
  let invalid=!validDate(row.updated),roots=0,states=0,hold=false
  const parents=new Set<string>(),counts:number[]=[]
  for(const label of row.labels){
    if(!/^lt-/i.test(label))continue
    if(label==='lt-root') roots++
    else if(label==='lt-ok'||label==='lt-hold'){states++;hold ||= label==='lt-hold'}
    else if(/^lt-n-[1-4]$/.test(label))counts.push(Number(label.slice(-1)))
    else if(label.startsWith('lt-from-')){
      const p=label.slice(8)
      if(!validKey(p)||p.split('-')[0]!==project||parents.has(p))invalid=true
      else parents.add(p)
    }else invalid=true
  }
  const origin=roots===1 && !parents.size && !counts.length
  const derivative=roots===0 && counts.length===1 && counts[0]===parents.size
  return {key:row.key,parents:[...parents].sort().slice(0,4),hold,
    invalid:invalid||states!==1||!(origin||derivative),updated:validDate(row.updated)?row.updated:''}
}
function cycle(graph:Map<string,NodeInfo>){
  const active=new Set<string>(),done=new Set<string>()
  function visit(k:string):boolean{
    if(active.has(k))return true
    if(done.has(k))return false
    active.add(k)
    if(graph.get(k)?.parents.some(visit))return true
    active.delete(k);done.add(k)
    return false
  }
  return [...graph.keys()].some(visit)
}
const signature=(r:Lot)=>JSON.stringify([r.updated,[...r.labels].sort()])
export async function inspect(start:string,read:Reader,budget=8000):Promise<Inspection>{
  if(!validKey(start))throw new Error('BAD_INPUT')
  const project=start.split('-')[0], deadline=Date.now()+budget
  const graph=new Map<string,NodeInfo>(), versions=new Map<string,string>()
  const paths=new Map<string,string[]>([[start,[start]]]), reasons=new Set<Problem>()
  const queue=[start]
  function finish(erase?:Problem):Inspection{
    if(erase){
      graph.clear(); paths.clear(); versions.clear();queue.length=0;reasons.clear();reasons.add(erase)
    }
    const nodes=[...graph.values()].map(n=>({...n,parents:n.parents.filter(p=>graph.has(p))}))
    const holds=nodes.filter(n=>n.hold).map(n=>n.key).sort()
    return {graph:nodes,summary:{schemaVersion:1,
      status:holds.length?'HOLD':reasons.size?'UNKNOWN':'NO_HOLD_FOUND',
      coverage:reasons.size?'PARTIAL':'COMPLETE', readCount:nodes.length,holdCount:holds.length,
      paths:holds.slice(0,3).map(k=>paths.get(k)!),pathsTruncated:holds.length>3,
      reasons:[...reasons].sort(),checkedAt:new Date().toISOString()}}
  }
  async function fetchOne(key:string):Promise<Lot|Failure>{
    const left=deadline-Date.now()
    if(left<=0)return {error:'LIMIT'}
    const ctl=new AbortController()
    let timer:ReturnType<typeof setTimeout>|undefined
    const expired=new Promise<Failure>(resolve=>{
      timer=setTimeout(()=>{resolve({error:'LIMIT'});ctl.abort()},left)
    })
    try{
      const row=await Promise.race([read(key,ctl.signal),expired])
      if(Date.now()>=deadline)return {error:'LIMIT'}
      if('error' in row)return row
      if(row.key!==key)return {error:'UNAVAILABLE'}
      return row
    }catch(e){
      if(ctl.signal.aborted)return {error:'LIMIT'}
      if(e instanceof Error && /NEEDS_AUTHENTICATION|NeedsAuthentication|AUTH_REQUIRED/i.test(e.name))return {error:'CONSENT_REQUIRED'}
      return {error:'TRANSIENT'}
    }finally{clearTimeout(timer)}
  }
  let seen=0
  while(queue.length&&seen<24&&Date.now()<deadline){
    const batch=queue.splice(0,Math.min(3,24-seen)); seen+=batch.length
    for(const row of await Promise.all(batch.map(fetchOne))){
      if('error' in row){
        if(row.error==='CONSENT_REQUIRED')return finish(row.error)
        reasons.add(row.error);continue
      }
      const node=interpret(row,project)
      graph.set(row.key,node);versions.set(row.key,signature(row))
      if(node.invalid)reasons.add('INVALID_RECORD')
      for(const key of node.parents)if(!paths.has(key)){
        paths.set(key,[...paths.get(row.key)!,key]);queue.push(key)
      }
    }
  }
  if(queue.length)reasons.add('LIMIT')
  if(cycle(graph))reasons.add('CYCLE')
  const verify=[...graph.keys()]
  while(verify.length&&Date.now()<deadline){
    const batch=verify.splice(0,3)
    for(const row of await Promise.all(batch.map(fetchOne))){
      if('error' in row){
        if(row.error==='UNAVAILABLE'||row.error==='CONSENT_REQUIRED')return finish(row.error)
        reasons.add(row.error);continue
      }
      if(versions.get(row.key)!==signature(row)){
        reasons.add('UNSTABLE')
        const updated=interpret(row,project)
        if(updated.invalid)reasons.add('INVALID_RECORD')
        if(updated.hold)graph.get(row.key)!.hold=true
      }
    }
  }
  if(verify.length)reasons.add('LIMIT')
  return finish()
}
