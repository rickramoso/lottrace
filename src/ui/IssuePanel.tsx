import React,{useEffect,useState,useRef} from 'react'
import ForgeReconciler,{Box,Button,Heading,Inline,Link,Lozenge,SectionMessage,Spinner,Stack,Text, useProductContext} from '@forge/react'
import {invoke} from '@forge/bridge'
import type {Inspection,Problem} from '../engine'

const why:Record<Problem,string>={
  UNAVAILABLE:'A record is unavailable. Check access or ask the lot owner to verify the reference.',
  CONSENT_REQUIRED:'Authorize LotTrace in Jira and run the check again.',
  CYCLE:'A chain leads back to a previous lot. Review the parent links.',
  INVALID_RECORD:'Check the status, parent count and input labels on the flagged records.',
  LIMIT:'The check reached its time or lot limit. Inspect a smaller branch.',
  RATE_LIMIT:'Jira is busy. Wait before trying again.',
  TRANSIENT:'Jira did not return all records. Try again shortly.',
  UNSTABLE:'Records changed during review. The paths reflect the first reading. Check again.'
}
const Issue=({id}:{id:string})=><Link href={'/browse/'+id} openNewTab>{id}</Link>
function Evidence({value}:{value:Inspection}){
  const {summary:s,graph}=value
  const partial=s.coverage==='PARTIAL'
  const title=s.status==='HOLD' ? (partial?'Provisional hold evidence':'Quality hold found') :
    partial?'Review incomplete':'No hold found in declared lots'
  return <Stack space="space.200">
    <SectionMessage appearance={s.status==='HOLD'?'error':partial?'warning':'information'} title={title}>
      <Text>{s.holdCount} held · {s.readCount} readable · {partial?'Partial coverage':'All declared inputs checked'}</Text>
      {s.reasons.map(r=><Text key={r}>{why[r]}</Text>)}
      {!partial&&<Text>Results cover only the inputs recorded in Jira. Quality staff decide whether to release the lot.</Text>}
    </SectionMessage>
    {s.paths.length>0&&<Stack space="space.075">
      <Heading size="small">Shortest paths to held lots</Heading>
      {s.paths.map(p=><Inline key={p.join('/')} space="space.075" alignBlock="center" shouldWrap>
        {p.flatMap((k,i)=>i>0?[<Text key={'sep-'+k}>→</Text>,<Text key={k}><Issue id={k}/></Text>]:[<Text key={k}><Issue id={k}/></Text>])}
      </Inline>)}
      {s.pathsTruncated&&<Text>Showing three paths. All visible held lots are listed below.</Text>}
    </Stack>}
    {graph.length>0&&<Stack space="space.100">
      <Heading size="small">Lot records</Heading>
      {graph.map(n=><Box key={n.key} padding="space.100" backgroundColor="color.background.neutral.subtle">
        <Stack space="space.050">
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Issue id={n.key}/>
            {n.hold&&<Lozenge appearance="removed">Hold</Lozenge>}
            {n.invalid&&<Lozenge appearance="moved">Check labels</Lozenge>}
            {!n.invalid&&!n.hold&&<Lozenge>OK label</Lozenge>}
            {n.parents.length>0&&<Text>Inputs · {n.parents.join(', ')}</Text>}
          </Inline>
          {n.updated&&<Text>Last update · {new Date(n.updated).toUTCString()}</Text>}
        </Stack>
      </Box>)}
    </Stack>}
    {graph.some(n=>n.invalid)&&<SectionMessage appearance="information" title="Set up a lot with Jira labels">
      <Text>Give each lot one status, lt-ok or lt-hold. Add lt-root to a raw input.</Text>
      <Text>On a derived lot use lt-n-1 and lt-from-LOT-10 for one input. Replace LOT-10 with its actual Jira key. Count up to four distinct inputs in this project.</Text>
    </SectionMessage>}
    <Text>Checked · {new Date(s.checkedAt).toUTCString()}</Text>
  </Stack>
}
function Panel(){
  const context=useProductContext()
  const key=context?.extension?.issue?.key
  const [revision,setRevision]=useState(0)
  const [current,setCurrent]=useState<{id:string;data?:Inspection;error?:string}>()
  const request=useRef(0)
  const id=key+'@'+revision
  const visible=current?.id===id?current:undefined
  useEffect(()=>{
    if(!key)return
    const ticket=++request.current
    invoke<Inspection|{error:string}>('traceCurrentLot').then(reply=>{
      const res='body' in reply?reply.body:reply
      if(ticket!==request.current)return
      setCurrent('error' in res?{id,error:'Open a Jira issue with a supported project key.'}:{id,data:res})
    }).catch(()=>{if(ticket===request.current)setCurrent({id,error:'Jira could not complete this review. Check your app access and try again.'})})
    return ()=>{request.current++}
  },[id,key])
  return <Stack space="space.150">
    <Inline spread="space-between" alignBlock="center" shouldWrap>
      <Inline space="space.075" alignBlock="center">
        <Text weight="bold">LotTrace</Text>
        <Text>· {key||'Quality review'}</Text>
      </Inline>
      <Button appearance="default" isDisabled={!visible} onClick={()=>{setCurrent(undefined);setRevision(x=>x+1)}}>Check again</Button>
    </Inline>
    {!visible&&<Inline space="space.100"><Spinner size="small"/><Text>Checking declared inputs…</Text></Inline>}
    {visible?.error&&<SectionMessage appearance="warning"><Text>{visible.error}</Text></SectionMessage>}
    {visible?.data&&<Evidence value={visible.data}/>}
  </Stack>
}
ForgeReconciler.render(<Panel/>)
