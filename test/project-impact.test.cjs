const a=require('node:assert/strict'), {test}=require('node:test')
const {buildSync}=require('esbuild')

function load(api){
  const bundle=buildSync({entryPoints:['src/index.ts'],bundle:true,packages:'external',write:false,platform:'node',format:'cjs'})
  const m={exports:{}}
  new Function('module','exports','require',bundle.outputFiles[0].text)(m,m.exports,n=>n==='@forge/api'?api:require(n))
  return m.exports
}
function loadEngine(){
  const bundle=buildSync({entryPoints:['src/engine.ts'],bundle:true,packages:'external',write:false,platform:'node',format:'cjs'})
  const m={exports:{}}
  new Function('module','exports','require',bundle.outputFiles[0].text)(m,m.exports,require)
  return m.exports
}

function projectFixture(issuesByKey, opts={}){
  const calls=[]
  let searchCount=0
  const api={
    route:String.raw,
    asUser:()=>({
      requestJira:async (url,opt)=>{
        calls.push([url,opt.method])
        if(url==='/rest/api/3/search/jql' && opt.method==='POST'){
          searchCount++
          const delta=searchCount>=2 ? opts.secondSearch : null
          if(typeof delta==='number')return {ok:false,status:delta}
          const src=delta?.issues || issuesByKey
          const issues=Object.entries(src).filter(([,v])=>typeof v!=='number').map(([key,v])=>({
            key,
            fields:{
              labels:Array.isArray(v)?v:v.labels,
              updated:(Array.isArray(v)?null:v.updated)||'2026-12-15T19:00:00Z',
              summary:(Array.isArray(v)?null:v.summary)||`Batch ${key}`
            }
          }))
          return {ok:true,json:async()=>({issues,isLast:!(delta?.truncated ?? opts.truncated)})}
        }
        const key=url.split('/').at(-1).split('?')[0]
        const val=issuesByKey[key]??404
        if(typeof val==='number')return {ok:false,status:val}
        return {ok:true,json:async()=>({
          key,
          fields:{
            labels:Array.isArray(val)?val:val.labels,
            updated:(Array.isArray(val)?null:val.updated)||'2026-12-15T19:00:00Z'
          }
        })}
      }
    })
  }
  const m=load(api)
  return {
    calls,
    board:(projectKey='LOT')=>m.panel({call:{functionKey:'getProjectBoard',payload:{}},context:{extension:{project:{key:projectKey}}}}),
    traceByKey:(issueKey,projectKey='LOT')=>m.panel({call:{functionKey:'traceLotByKey',payload:{issueKey}},context:{extension:{project:{key:projectKey}}}}),
    impactResolver:(issueKey,projectKey='LOT')=>m.panel({call:{functionKey:'traceImpactByKey',payload:{issueKey}},context:{extension:{project:{key:projectKey}}}}),
    impactMcp:async(issueKey)=>JSON.parse(await m.impact({issueKey}))
  }
}

const demoProject={
  'LOT-1':['lt-root','lt-hold'],
  'LOT-2':['lt-ok','lt-n-1','lt-from-LOT-1'],
  'LOT-3':['lt-ok','lt-n-1','lt-from-LOT-1'],
  'LOT-4':['lt-ok','lt-n-2','lt-from-LOT-2','lt-from-LOT-3'],
  'LOT-5':['lt-root','lt-ok'],
  'LOT-6':['lt-ok','lt-n-1','lt-from-LOT-5'],
  'LOT-7':['lt-ok','lt-n-2','lt-from-LOT-2','lt-from-LOT-999'],
  'LOT-8':['lt-ok','lt-n-1','lt-from-LOT-9'],
  'LOT-9':['lt-ok','lt-n-1','lt-from-LOT-8'],
  'LOT-10':['lt-ok','lt-from-LOT-5'],
  'LOT-11':['unrelated-jira-task']
}

test('getProjectBoard computes KPIs, ignores non-lot issues, and detects holds + gaps',async()=>{
  const h=projectFixture(demoProject)
  const b=await h.board('LOT')
  a.equal(b.projectKey,'LOT')
  a.equal(b.scannedCount,10) // LOT-11 ignored because it has no lt-* labels
  a.equal(b.holdSources,1)   // LOT-1
  a.equal(b.impactedBatches,4) // LOT-2, LOT-3, LOT-4, LOT-7
  a.equal(b.cleanBatches,2)  // LOT-5, LOT-6
  a.equal(b.coverage,'COMPLETE')
  const lot1=b.lots.find(l=>l.key==='LOT-1')
  a.equal(lot1.affectedCount,4)
  const lot7=b.lots.find(l=>l.key==='LOT-7')
  a.equal(lot7.status,'HOLD')
  a.equal(lot7.coverage,'PARTIAL')
  a.ok(lot7.reasons.includes('UNAVAILABLE'))
  a.doesNotMatch(JSON.stringify(b),/LOT-999/)
  a.ok(h.calls.every(([url,verb])=>url==='/rest/api/3/search/jql'&&verb==='POST'))
})

test('trace-impact finds all downstream batches for LOT-1 in both resolver and Rovo MCP',async()=>{
  for(const mode of ['impactResolver','impactMcp']){
    const h=projectFixture(demoProject)
    const out=await h[mode]('LOT-1')
    a.equal(out.sourceKey,'LOT-1')
    a.equal(out.sourceStatus,'HOLD')
    a.equal(out.affectedCount,4)
    a.deepEqual(out.affectedLots.map(x=>x.key),['LOT-2','LOT-3','LOT-4','LOT-7'])
    a.deepEqual(out.affectedLots.find(x=>x.key==='LOT-4').path,['LOT-1','LOT-2','LOT-4'])
    a.deepEqual(out.affectedLots.find(x=>x.key==='LOT-7').path,['LOT-1','LOT-2','LOT-7'])
    if(mode==='impactMcp')a.match(out.notice,/Never authorize shipment or recall completion/)
  }
})

test('getProjectBoard and trace-impact erase all evidence if a lot disappears or access is revoked on pass 2',async()=>{
  const shrunk={...demoProject}
  delete shrunk['LOT-1']
  for(const secondSearch of [403,401,{issues:shrunk}]){
    const h1=projectFixture(demoProject,{secondSearch})
    const b=await h1.board('LOT')
    a.equal(b.scannedCount,0)
    a.deepEqual(b.lots,[])
    a.equal(b.coverage,'PARTIAL')
    a.doesNotMatch(JSON.stringify(b),/LOT-1|LOT-4/)

    const h2=projectFixture(demoProject,{secondSearch})
    const imp=await h2.impactMcp('LOT-1')
    a.equal(imp.sourceStatus,'UNKNOWN')
    a.equal(imp.affectedCount,0)
    a.deepEqual(imp.affectedLots,[])
    a.equal(imp.coverage,'PARTIAL')
    a.doesNotMatch(JSON.stringify(imp),/LOT-4|LOT-7/)
  }
})

test('getProjectBoard marks UNSTABLE on concurrent edit and LIMIT when search is truncated',async()=>{
  const edited={...demoProject,'LOT-5':{labels:['lt-root','lt-hold'],updated:'2026-12-15T19:01:00Z'}}
  const h=projectFixture(demoProject,{secondSearch:{issues:edited},truncated:true})
  const b=await h.board('LOT')
  a.equal(b.coverage,'PARTIAL')
  a.ok(b.reasons.includes('UNSTABLE'))
  a.ok(b.reasons.includes('LIMIT'))
})

test('Cross-project resolver calls and malformed MCP keys are rejected before Jira',async()=>{
  const h=projectFixture(demoProject)
  a.deepEqual(await h.traceByKey('OTHER-1','LOT'),{error:'BAD_INPUT'})
  a.deepEqual(await h.impactResolver('OTHER-1','LOT'),{error:'BAD_INPUT'})
  a.deepEqual(await h.impactMcp('https://evil.example/LOT-1'),{error:'BAD_INPUT'})
  a.equal(h.calls.length,0)
})

test('buildLabels validates canonical root and derived label sets',()=>{
  const {buildLabels}=loadEngine()
  const r1=buildLabels({projectKey:'LOT',role:'ROOT',hold:true,parents:[]})
  a.equal(r1.valid,true)
  a.deepEqual(r1.labels,['lt-hold','lt-root'])

  const r2=buildLabels({projectKey:'LOT',role:'DERIVED',hold:false,parents:['lot-3','LOT-2']})
  a.equal(r2.valid,true)
  a.deepEqual(r2.labels,['lt-from-LOT-2','lt-from-LOT-3','lt-n-2','lt-ok'])

  const r3=buildLabels({projectKey:'LOT',role:'DERIVED',hold:false,parents:['OTHER-1']})
  a.equal(r3.valid,false)

  const r4=buildLabels({projectKey:'LOT',role:'DERIVED',hold:false,parents:['LOT-1','LOT-2','LOT-3','LOT-4','LOT-5']})
  a.equal(r4.valid,false)

  const r5=buildLabels({projectKey:'LOT',role:'DERIVED',hold:false,parents:['LOT-4'],selfKey:'LOT-4'})
  a.equal(r5.valid,false)
})

test('Property test: 500 synthetic DAGs satisfy upstream <-> downstream recall duality',async()=>{
  const {inspect,analyzeImpact}=loadEngine()
  let seed=20261216
  const rand=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296}
  for(let g=0;g<500;g++){
    const n=6+Math.floor(rand()*10) // 6..15 lots per project
    const rows={}
    for(let i=1;i<=n;i++){
      const key=`DAG-${i}`
      if(i<=2){
        rows[key]={key,labels:['lt-root',i===1?'lt-hold':'lt-ok'],updated:'2026-12-15T19:00:00Z',summary:`Raw ${i}`}
      }else{
        const k=1+Math.floor(rand()*Math.min(3,i-1))
        const parents=new Set()
        while(parents.size<k)parents.add(`DAG-${1+Math.floor(rand()*(i-1))}`)
        const list=[...parents]
        rows[key]={key,labels:['lt-ok',`lt-n-${list.length}`,...list.map(p=>`lt-from-${p}`)],updated:'2026-12-15T19:00:00Z',summary:`Lot ${i}`}
      }
    }
    const read=async(key)=>rows[key]||{error:'UNAVAILABLE'}
    const scan=async()=>({issues:Object.values(rows),truncated:false})
    const imp=await analyzeImpact('DAG-1',scan,read)
    const affectedSet=new Set(imp.affectedLots.map(x=>x.key))
    for(let i=2;i<=n;i++){
      const key=`DAG-${i}`
      const up=await inspect(key,read)
      a.equal(up.summary.status==='HOLD',affectedSet.has(key),`Mismatch in DAG ${g} for ${key}`)
    }
  }
})
