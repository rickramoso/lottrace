const a=require('node:assert/strict'), {test}=require('node:test')
const {buildSync}=require('esbuild')
const inputs=require('./lottrace-cases.json').cases
function load(api){
 const bundle=buildSync({entryPoints:['src/index.ts'],bundle:true,packages:'external',write:false,platform:'node',format:'cjs'})
 const m={exports:{}}
 new Function('module','exports','require',bundle.outputFiles[0].text)(m,m.exports,n=>n==='@forge/api'?api:require(n))
 return m.exports
}
function fixture(f,delay=0){
 const calls=[],seen=new Set()
 const api={route:String.raw,asUser:()=>({requestJira:async (url,opt)=>{
   calls.push([url,opt.method])
   const key=url.split('/').at(-1).split('?')[0]
   let value=f.responses[key]??404
   const delta=seen.has(key)?f.recheck?.[key]:null
   seen.add(key)
   if(delay)await new Promise(r=>setTimeout(r,delay))
   if(typeof delta==='number')value=delta
   if(typeof value==='number')return {ok:false,status:value}
   return {ok:true,json:async()=>({key:delta?.key||key,fields:{labels:value,updated:'2026-12-15T19:00:00Z',...delta}})}
 }})}
 const m=load(api)
 return {calls, panel:()=>m.panel({call:{functionKey:'traceCurrentLot',payload:{issueKey:'BAD-7'}},context:{extension:{issue:{key:f.issueKey}}}}),mcp:async()=>JSON.parse(await m.trace({issueKey:f.issueKey}))}
}
for(const f of inputs) test(f.id+' both handlers, simulated Jira transport',async()=>{
 for(const channel of ['panel','mcp']){
   const h=fixture(f),o=await h[channel]()
   const {checkedAt,notice,...summary}=o.summary||o
   a.deepEqual(summary,f.expected)
   a.ok(Number.isFinite(Date.parse(checkedAt)))
   a.ok(h.calls.length<=48)
   a.ok(h.calls.every(([url,verb])=>verb==='GET'&&/^\/rest\/api\/3\/issue\/LOT-[0-9]+\?fields=labels,updated$/.test(url)))
   a.deepEqual(h.calls[0],['/rest/api/3/issue/'+f.issueKey+'?fields=labels,updated','GET'])
   if(f.id==='T01'&&channel==='panel')a.equal(o.graph.flatMap(n=>n.parents).length,4)
   if(f.id==='T03')a.doesNotMatch(JSON.stringify(o),/LOT-30/)
 }
})
for(const [name,delta,why] of [['revoked',403,'UNAVAILABLE'],['missing',404,'UNAVAILABLE'],['moved',{key:'NEW-2'},'UNAVAILABLE'],['consent',401,'CONSENT_REQUIRED']]){
 test('discard evidence after '+name,async()=>{
  for(const channel of ['panel','mcp']){
   const h=fixture({...inputs[0],recheck:{'LOT-20':{labels:['lt-hold','lt-n-1','lt-from-LOT-10']},'LOT-10':delta}})
   const o=await h[channel](),s=o.summary||o
   a.deepEqual([s.status,s.coverage,s.readCount,s.holdCount,s.paths,s.reasons],['UNKNOWN','PARTIAL',0,0,[],[why]])
   a.doesNotMatch(JSON.stringify(o),/LOT-|NEW-|UNSTABLE|lt-hold/)
   if(channel==='panel')a.deepEqual(o.graph,[])
  }
 })
}
test('Unexpected input never reaches Jira',async()=>{
 const h=fixture({issueKey:'https://invalid.example/'})
 a.deepEqual(await h.panel(),{error:'BAD_INPUT'})
 a.deepEqual(await h.mcp(),{error:'BAD_INPUT'})
 a.equal(h.calls.length,0)
})
test('Changed status becomes provisional',async()=>{
 const h=fixture({...inputs[1],recheck:{'LOT-10':{labels:['lt-root','lt-hold']}}})
 const o=await h.mcp()
 a.deepEqual([o.status,o.coverage,o.holdCount,o.reasons],['HOLD','PARTIAL',1,['UNSTABLE']])
})
test('Input order and shortest path are independent of latency',async()=>{
 const h=fixture(inputs[0],2)
 a.deepEqual((await h.panel()).summary.paths,[['LOT-40','LOT-20','LOT-10']])
})
