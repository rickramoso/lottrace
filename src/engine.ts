export type Problem = 'UNAVAILABLE'|'INVALID_RECORD'|'TRANSIENT'|'RATE_LIMIT'|'LIMIT'|'CONSENT_REQUIRED'|'UNSTABLE'|'CYCLE'
export type Failure = {error:Problem}
export type Lot = { key:string; labels:string[]; updated:string }
export type ProjectLot = Lot & { summary:string }
export type Reader = (key:string, signal:AbortSignal)=>Promise<Lot|Failure>
export type ProjectScanResult = { issues:ProjectLot[]; truncated:boolean }
export type ProjectScanner = (project:string, signal:AbortSignal)=>Promise<ProjectScanResult|Failure>
export type NodeInfo = {key:string; parents:string[]; hold:boolean; invalid:boolean; updated:string}
export type Summary = {
  schemaVersion:1; status:'HOLD'|'NO_HOLD_FOUND'|'UNKNOWN'; coverage:'PARTIAL'|'COMPLETE'
  readCount:number; holdCount:number; paths:string[][]; pathsTruncated:boolean
  reasons:Problem[]; checkedAt:string
}
export type Inspection = {summary:Summary; graph:NodeInfo[]}
export type BatchOverview = {
  key:string; summary:string; role:'ROOT'|'DERIVED'|'INVALID'
  ownHold:boolean; status:'HOLD'|'NO_HOLD_FOUND'|'UNKNOWN'; coverage:'COMPLETE'|'PARTIAL'
  holdCount:number; readCount:number; parents:string[]; directChildren:string[]
  affectedCount:number; shortestHoldPath:string[]; reasons:Problem[]; updated:string
}
export type ProjectOverview = {
  schemaVersion:1; projectKey:string; coverage:'COMPLETE'|'PARTIAL'
  scannedCount:number; holdSources:number; impactedBatches:number
  cleanBatches:number; flaggedBatches:number; reasons:Problem[]
  lots:BatchOverview[]; checkedAt:string
}
export type ImpactEntry = {
  key:string; summary:string; ownHold:boolean; depth:number; path:string[]
}
export type ImpactSummary = {
  schemaVersion:1; sourceKey:string; sourceStatus:'HOLD'|'OK'|'INVALID'|'UNKNOWN'
  coverage:'COMPLETE'|'PARTIAL'; scannedCount:number; affectedCount:number
  affectedLots:ImpactEntry[]; reasons:Problem[]; checkedAt:string
}
export type LabelBuildResult = { labels:string[]; valid:boolean; errors:string[] }

export const validKey=(v:unknown): v is string=>typeof v==='string' && /^[A-Z][A-Z0-9]{1,9}-[1-9][0-9]{0,9}$/.test(v)
export const validProject=(v:unknown): v is string=>typeof v==='string' && /^[A-Z][A-Z0-9]{1,9}$/.test(v)
export const hasLotLabel=(labels:string[])=>labels.some(l=>/^lt-/i.test(l))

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
function lotRole(row:Lot, node:NodeInfo):'ROOT'|'DERIVED'|'INVALID'{
  if(node.invalid)return 'INVALID'
  return row.labels.includes('lt-root')?'ROOT':'DERIVED'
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

export function buildLabels(input:{
  projectKey:string; role:'ROOT'|'DERIVED'; hold:boolean; parents:string[]; selfKey?:string
}):LabelBuildResult{
  const errors:string[]=[]
  if(!validProject(input.projectKey))errors.push('Invalid project key.')
  const status=input.hold?'lt-hold':'lt-ok'
  if(input.role==='ROOT'){
    return {labels:['lt-root',status].sort(),valid:errors.length===0,errors}
  }
  const clean=input.parents.map(p=>p.trim().toUpperCase()).filter(Boolean)
  const unique=[...new Set(clean)].sort()
  if(unique.length===0)errors.push('Select at least one upstream input lot.')
  if(unique.length>4)errors.push('A derived lot supports at most four direct inputs.')
  if(unique.length!==clean.length)errors.push('Duplicate parent lot keys were removed.')
  for(const p of unique){
    if(!validKey(p))errors.push(`Invalid Jira key: ${p}`)
    else if(validProject(input.projectKey)&&p.split('-')[0]!==input.projectKey)errors.push(`Input ${p} must belong to project ${input.projectKey}.`)
    else if(input.selfKey&&p===input.selfKey.trim().toUpperCase())errors.push(`A lot cannot reference itself (${p}).`)
  }
  const labels=unique.length>0&&unique.length<=4
    ?[status,`lt-n-${unique.length}`,...unique.map(p=>`lt-from-${p}`)].sort()
    :[status]
  return {labels,valid:errors.length===0,errors}
}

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

async function runBoundedScan(projectKey:string, scan:ProjectScanner, deadline:number):Promise<ProjectScanResult|Failure>{
  const left=deadline-Date.now()
  if(left<=0)return {error:'LIMIT'}
  const ctl=new AbortController()
  let timer:ReturnType<typeof setTimeout>|undefined
  const expired=new Promise<Failure>(resolve=>{
    timer=setTimeout(()=>{resolve({error:'LIMIT'});ctl.abort()},left)
  })
  try{
    const res=await Promise.race([scan(projectKey,ctl.signal),expired])
    if(Date.now()>=deadline)return {error:'LIMIT'}
    return res
  }catch(e){
    if(ctl.signal.aborted)return {error:'LIMIT'}
    if(e instanceof Error && /NEEDS_AUTHENTICATION|NeedsAuthentication|AUTH_REQUIRED/i.test(e.name))return {error:'CONSENT_REQUIRED'}
    return {error:'TRANSIENT'}
  }finally{clearTimeout(timer)}
}

type VerifiedProject = {
  rows:Map<string,ProjectLot>; nodes:Map<string,NodeInfo>
  children:Map<string,string[]>; reasons:Set<Problem>
  erased?:Problem
}

async function scanVerifiedProject(projectKey:string, scan:ProjectScanner, budget=9000):Promise<VerifiedProject>{
  const deadline=Date.now()+budget
  const rows=new Map<string,ProjectLot>(), nodes=new Map<string,NodeInfo>(), versions=new Map<string,string>()
  const reasons=new Set<Problem>()
  const p1=await runBoundedScan(projectKey,scan,deadline)
  if('error' in p1)return {rows:new Map(),nodes:new Map(),children:new Map(),reasons:new Set([p1.error]),erased:p1.error}
  if(p1.truncated)reasons.add('LIMIT')
  for(const r of p1.issues){
    if(!validKey(r.key)||r.key.split('-')[0]!==projectKey)continue
    if(!hasLotLabel(r.labels))continue
    rows.set(r.key,r)
    nodes.set(r.key,interpret(r,projectKey))
    versions.set(r.key,signature(r))
  }
  // Pass 2: verify no permission revocation or concurrent edits occurred mid-scan.
  const p2=await runBoundedScan(projectKey,scan,deadline)
  if('error' in p2){
    if(p2.error==='UNAVAILABLE'||p2.error==='CONSENT_REQUIRED'){
      return {rows:new Map(),nodes:new Map(),children:new Map(),reasons:new Set([p2.error]),erased:p2.error}
    }
    reasons.add(p2.error)
  }else{
    if(p2.truncated)reasons.add('LIMIT')
    const p2Map=new Map<string,ProjectLot>()
    for(const r of p2.issues){
      if(validKey(r.key)&&r.key.split('-')[0]===projectKey&&hasLotLabel(r.labels))p2Map.set(r.key,r)
    }
    for(const [k,sig] of versions){
      const after=p2Map.get(k)
      if(!after){
        // A previously readable lot disappeared or had access revoked during pass 2: erase evidence.
        return {rows:new Map(),nodes:new Map(),children:new Map(),reasons:new Set(['UNAVAILABLE']),erased:'UNAVAILABLE'}
      }
      if(signature(after)!==sig){
        reasons.add('UNSTABLE')
        const updated=interpret(after,projectKey)
        if(updated.invalid)nodes.get(k)!.invalid=true
        if(updated.hold)nodes.get(k)!.hold=true
      }
    }
    for(const k of p2Map.keys())if(!versions.has(k))reasons.add('UNSTABLE')
  }
  const children=new Map<string,string[]>()
  for(const k of nodes.keys())children.set(k,[])
  for(const n of nodes.values()){
    for(const p of n.parents){
      if(nodes.has(p))children.get(p)!.push(n.key)
    }
  }
  for(const list of children.values())list.sort(compareKeys)
  return {rows,nodes,children,reasons}
}

function compareKeys(a:string,b:string){
  const [pa,na]=a.split('-'), [pb,nb]=b.split('-')
  return pa===pb ? Number(na)-Number(nb) : pa.localeCompare(pb)
}

function downstreamFrom(sourceKey:string, nodes:Map<string,NodeInfo>, rows:Map<string,ProjectLot>, children:Map<string,string[]>):ImpactEntry[]{
  const paths=new Map<string,string[]>([[sourceKey,[sourceKey]]])
  const queue=[sourceKey]
  const out:ImpactEntry[]=[]
  while(queue.length){
    const cur=queue.shift()!
    for(const child of children.get(cur)||[]){
      if(paths.has(child))continue
      const p=[...paths.get(cur)!,child]
      paths.set(child,p)
      queue.push(child)
      const n=nodes.get(child)!, r=rows.get(child)!
      out.push({key:child,summary:r.summary,ownHold:n.hold,depth:p.length-1,path:p})
    }
  }
  out.sort((a,b)=>a.depth-b.depth || compareKeys(a.key,b.key))
  return out
}

export async function scanProject(projectKey:string, scan:ProjectScanner, budget=9000):Promise<ProjectOverview>{
  if(!validProject(projectKey))throw new Error('BAD_INPUT')
  const v=await scanVerifiedProject(projectKey,scan,budget)
  const checkedAt=new Date().toISOString()
  if(v.erased){
    return {schemaVersion:1,projectKey,coverage:'PARTIAL',scannedCount:0,holdSources:0,
      impactedBatches:0,cleanBatches:0,flaggedBatches:0,reasons:[v.erased],lots:[],checkedAt}
  }
  const keys=[...v.nodes.keys()].sort(compareKeys)
  const lots:BatchOverview[]=[]
  let holdSources=0, impactedBatches=0, cleanBatches=0, flaggedBatches=0
  for(const start of keys){
    const localReasons=new Set<Problem>(v.reasons)
    const visited=new Map<string,NodeInfo>()
    const paths=new Map<string,string[]>([[start,[start]]])
    const queue=[start]
    while(queue.length){
      const cur=queue.shift()!
      const node=v.nodes.get(cur)
      if(!node){localReasons.add('UNAVAILABLE');continue}
      if(visited.has(cur))continue
      visited.set(cur,node)
      if(node.invalid)localReasons.add('INVALID_RECORD')
      for(const p of node.parents){
        if(!v.nodes.has(p)){localReasons.add('UNAVAILABLE');continue}
        if(!paths.has(p)){paths.set(p,[...paths.get(cur)!,p]);queue.push(p)}
      }
    }
    if(cycle(visited))localReasons.add('CYCLE')
    const holds=[...visited.values()].filter(n=>n.hold).map(n=>n.key).sort(compareKeys)
    const status=holds.length?'HOLD':localReasons.size?'UNKNOWN':'NO_HOLD_FOUND'
    const coverage=localReasons.size?'PARTIAL':'COMPLETE'
    const self=v.nodes.get(start)!, row=v.rows.get(start)!
    const role=lotRole(row,self)
    const downstream=downstreamFrom(start,v.nodes,v.rows,v.children)
    if(self.hold)holdSources++
    if(status==='HOLD'&&!self.hold)impactedBatches++
    if(status==='NO_HOLD_FOUND'&&coverage==='COMPLETE')cleanBatches++
    if(coverage==='PARTIAL'||role==='INVALID')flaggedBatches++
    lots.push({
      key:start,summary:row.summary,role,ownHold:self.hold,status,coverage,
      holdCount:holds.length,readCount:visited.size,
      parents:self.parents.filter(p=>v.nodes.has(p)),
      directChildren:v.children.get(start)||[],
      affectedCount:downstream.length,
      shortestHoldPath:holds.length?paths.get(holds[0])!:[],
      reasons:[...localReasons].sort(),updated:self.updated
    })
  }
  const projectReasons=new Set<Problem>(v.reasons)
  for(const l of lots)for(const r of l.reasons)projectReasons.add(r)
  return {
    schemaVersion:1,projectKey,coverage:v.reasons.size?'PARTIAL':'COMPLETE',
    scannedCount:lots.length,holdSources,impactedBatches,cleanBatches,flaggedBatches,
    reasons:[...projectReasons].sort(),lots,checkedAt
  }
}

export async function analyzeImpact(sourceKey:string, scan:ProjectScanner, readOne:Reader, budget=9000):Promise<ImpactSummary>{
  if(!validKey(sourceKey))throw new Error('BAD_INPUT')
  const projectKey=sourceKey.split('-')[0]
  const deadline=Date.now()+budget
  const checkedAt=()=>new Date().toISOString()
  // Confirm direct access to sourceKey first so restricted/missing sources fail closed.
  const ctl=new AbortController()
  let timer:ReturnType<typeof setTimeout>|undefined
  const expired=new Promise<Failure>(resolve=>{
    timer=setTimeout(()=>{resolve({error:'LIMIT'});ctl.abort()},Math.max(1,deadline-Date.now()))
  })
  let direct:Lot|Failure
  try{
    direct=await Promise.race([readOne(sourceKey,ctl.signal),expired])
  }catch(e){
    if(ctl.signal.aborted)direct={error:'LIMIT'}
    else if(e instanceof Error && /NEEDS_AUTHENTICATION|NeedsAuthentication|AUTH_REQUIRED/i.test(e.name))direct={error:'CONSENT_REQUIRED'}
    else direct={error:'TRANSIENT'}
  }finally{clearTimeout(timer)}
  if('error' in direct){
    return {schemaVersion:1,sourceKey,sourceStatus:'UNKNOWN',coverage:'PARTIAL',
      scannedCount:0,affectedCount:0,affectedLots:[],reasons:[direct.error],checkedAt:checkedAt()}
  }
  if(direct.key!==sourceKey){
    return {schemaVersion:1,sourceKey,sourceStatus:'UNKNOWN',coverage:'PARTIAL',
      scannedCount:0,affectedCount:0,affectedLots:[],reasons:['UNAVAILABLE'],checkedAt:checkedAt()}
  }
  const remaining=Math.max(1,deadline-Date.now())
  const v=await scanVerifiedProject(projectKey,scan,remaining)
  if(v.erased){
    return {schemaVersion:1,sourceKey,sourceStatus:'UNKNOWN',coverage:'PARTIAL',
      scannedCount:0,affectedCount:0,affectedLots:[],reasons:[v.erased],checkedAt:checkedAt()}
  }
  const sourceNode=v.nodes.get(sourceKey)
  if(!sourceNode){
    // Source exists and is readable, check if it simply lacks lt-* labels or changed
    const interpreted=interpret(direct,projectKey)
    const reasons=new Set<Problem>(v.reasons)
    if(interpreted.invalid)reasons.add('INVALID_RECORD')
    return {schemaVersion:1,sourceKey,sourceStatus:interpreted.invalid?'INVALID':interpreted.hold?'HOLD':'OK',
      coverage:reasons.size?'PARTIAL':'COMPLETE',scannedCount:v.nodes.size,
      affectedCount:0,affectedLots:[],reasons:[...reasons].sort(),checkedAt:checkedAt()}
  }
  const reasons=new Set<Problem>(v.reasons)
  if(sourceNode.invalid)reasons.add('INVALID_RECORD')
  const affectedLots=downstreamFrom(sourceKey,v.nodes,v.rows,v.children)
  const relevant=new Map<string,NodeInfo>([[sourceKey,sourceNode]])
  for(const a of affectedLots){
    const n=v.nodes.get(a.key)
    if(n){
      relevant.set(a.key,n)
      if(n.invalid)reasons.add('INVALID_RECORD')
    }
  }
  if(cycle(relevant))reasons.add('CYCLE')
  const sourceStatus=sourceNode.invalid?'INVALID':sourceNode.hold?'HOLD':'OK'
  return {
    schemaVersion:1,sourceKey,sourceStatus,coverage:reasons.size?'PARTIAL':'COMPLETE',
    scannedCount:v.nodes.size,affectedCount:affectedLots.length,affectedLots,
    reasons:[...reasons].sort(),checkedAt:checkedAt()
  }
}
