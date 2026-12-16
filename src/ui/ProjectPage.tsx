import React,{useEffect,useState,useRef} from 'react'
import ForgeReconciler,{
  Badge,Box,Button,Checkbox,Code,CodeBlock,DynamicTable,EmptyState,Heading,Inline,Link,Lozenge,
  RadioGroup,SectionMessage,Select,Spinner,Stack,Tab,TabList,TabPanel,Tabs,Tag,Text,xcss,useProductContext
} from '@forge/react'
import {invoke} from '@forge/bridge'
import {buildLabels,type BatchOverview,type ImpactSummary,type Inspection,type Problem,type ProjectOverview} from '../engine'

const why:Record<Problem,string>={
  UNAVAILABLE:'A referenced record is unavailable. Check permissions or verify the reference with the lot owner.',
  CONSENT_REQUIRED:'Authorize LotTrace in Jira and refresh this board.',
  CYCLE:'A cycle was detected in parent links. Review upstream references.',
  INVALID_RECORD:'One or more lots have incomplete or malformed LotTrace labels.',
  LIMIT:'The scan reached its safety bound (100 lots or time budget). Results are partial.',
  RATE_LIMIT:'Jira is rate-limiting requests. Wait a moment and refresh.',
  TRANSIENT:'Jira did not return all records. Refresh shortly.',
  UNSTABLE:'Records changed during the two-pass verification. Repeat the check.'
}

const kpiCard=xcss({
  backgroundColor:'color.background.neutral.subtle',
  padding:'space.150',
  borderRadius:'border.radius',
  borderStyle:'solid',
  borderWidth:'border.width',
  borderColor:'color.border'
})

const detailCard=xcss({
  backgroundColor:'color.background.neutral.subtle',
  padding:'space.200',
  borderRadius:'border.radius',
  borderStyle:'solid',
  borderWidth:'border.width',
  borderColor:'color.border',
  width:'100%'
})

const pageWrap=xcss({
  paddingBlock:'space.050'
})

const IssueLink=({id}:{id:string})=><Link href={'/browse/'+id} openNewTab>{id}</Link>

function VerdictLozenge({lot}:{lot:BatchOverview}){
  if(lot.status==='HOLD'){
    return <Lozenge appearance="removed">{lot.coverage==='PARTIAL'?'Provisional hold':'Hold found'}</Lozenge>
  }
  if(lot.coverage==='PARTIAL'||lot.status==='UNKNOWN'){
    return <Lozenge appearance="moved">Review incomplete</Lozenge>
  }
  return <Lozenge appearance="success">No hold found</Lozenge>
}

function RoleLozenge({role}:{role:BatchOverview['role']}){
  if(role==='ROOT')return <Lozenge appearance="inprogress">Raw input</Lozenge>
  if(role==='DERIVED')return <Lozenge>Derived lot</Lozenge>
  return <Lozenge appearance="moved">Check labels</Lozenge>
}

function UpstreamInspector({issueKey,onClose}:{issueKey:string;onClose:()=>void}){
  const [data,setData]=useState<Inspection|null>(null)
  const [err,setErr]=useState<string|null>(null)
  const [loading,setLoading]=useState(true)
  useEffect(()=>{
    let alive=true
    setLoading(true);setErr(null);setData(null)
    invoke<Inspection|{error:string}>('traceLotByKey',{issueKey}).then(reply=>{
      if(!alive)return
      const res='body' in reply?(reply as {body:Inspection|{error:string}}).body:reply
      if('error' in res)setErr('Could not trace '+issueKey+'.')
      else setData(res)
      setLoading(false)
    }).catch(()=>{
      if(!alive)return
      setErr('Jira could not complete the upstream trace.')
      setLoading(false)
    })
    return ()=>{alive=false}
  },[issueKey])

  return <Box xcss={detailCard}>
    <Stack space="space.150">
      <Inline spread="space-between" alignBlock="center" shouldWrap>
        <Inline space="space.100" alignBlock="center">
          <Heading size="small">Upstream trace · <IssueLink id={issueKey}/></Heading>
          {data&&<Lozenge appearance={data.summary.status==='HOLD'?'removed':data.summary.coverage==='PARTIAL'?'moved':'success'}>
            {data.summary.status==='HOLD'?'Hold':data.summary.coverage==='PARTIAL'?'Partial':'Clear'}
          </Lozenge>}
        </Inline>
        <Button appearance="subtle" onClick={onClose}>Close</Button>
      </Inline>
      {loading&&<Inline space="space.100"><Spinner size="small"/><Text>Running two-pass upstream trace…</Text></Inline>}
      {err&&<SectionMessage appearance="warning"><Text>{err}</Text></SectionMessage>}
      {data&&<Stack space="space.150">
        <Text>{data.summary.holdCount} held · {data.summary.readCount} readable · {data.summary.coverage==='PARTIAL'?'Partial coverage':'All declared inputs checked'}</Text>
        {data.summary.reasons.map(r=><Text key={r}>{why[r]}</Text>)}
        {data.summary.paths.length>0&&<Stack space="space.075">
          <Text weight="semibold">Shortest paths to held lots</Text>
          {data.summary.paths.map(p=><Inline key={p.join('/')} space="space.075" alignBlock="center" shouldWrap>
            {p.flatMap((k,i)=>i>0?[<Text key={'s-'+k}>→</Text>,<Text key={k}><IssueLink id={k}/></Text>]:[<Text key={k}><IssueLink id={k}/></Text>])}
          </Inline>)}
        </Stack>}
        <Inline space="space.100" shouldWrap>
          {data.graph.map(n=><Tag key={n.key} text={n.key+(n.hold?' (HOLD)':n.invalid?' (Check labels)':' (OK)')} color={n.hold?'redLight':n.invalid?'yellowLight':'greenLight'}/>)}
        </Inline>
      </Stack>}
    </Stack>
  </Box>
}

function RecallTab({lots,selectedKey,onSelectKey,onInspect}:{
  lots:BatchOverview[]; selectedKey:string; onSelectKey:(k:string)=>void; onInspect:(k:string)=>void
}){
  const [impact,setImpact]=useState<ImpactSummary|null>(null)
  const [loading,setLoading]=useState(false)
  const [err,setErr]=useState<string|null>(null)

  useEffect(()=>{
    if(!selectedKey){setImpact(null);return}
    let alive=true
    setLoading(true);setErr(null)
    invoke<ImpactSummary|{error:string}>('traceImpactByKey',{issueKey:selectedKey}).then(reply=>{
      if(!alive)return
      const res='body' in reply?(reply as {body:ImpactSummary|{error:string}}).body:reply
      if('error' in res)setErr('Could not run recall impact analysis for '+selectedKey+'.')
      else setImpact(res)
      setLoading(false)
    }).catch(()=>{
      if(!alive)return
      setErr('Jira could not complete recall impact analysis.')
      setLoading(false)
    })
    return ()=>{alive=false}
  },[selectedKey])

  const options=lots.map(l=>({
    label:`${l.key} · ${l.summary||'Lot'}${l.ownHold?' [HOLD]':''}`,
    value:l.key
  }))
  const currentOpt=options.find(o=>o.value===selectedKey)

  const head={
    cells:[
      {key:'lot',content:'Affected lot'},
      {key:'summary',content:'Summary'},
      {key:'own',content:'Own label'},
      {key:'path',content:'Shortest recall chain'},
      {key:'action',content:'Inspect'}
    ]
  }
  const rows=(impact?.affectedLots||[]).map(item=>({
    key:item.key,
    cells:[
      {key:'lot',content:<IssueLink id={item.key}/>},
      {key:'summary',content:<Text>{item.summary||'—'}</Text>},
      {key:'own',content:item.ownHold?<Lozenge appearance="removed">Hold</Lozenge>:<Lozenge>OK label</Lozenge>},
      {key:'path',content:<Inline space="space.050" alignBlock="center" shouldWrap>
        {item.path.flatMap((k,i)=>i>0?[<Text key={'a-'+k}>→</Text>,<Text key={k}><IssueLink id={k}/></Text>]:[<Text key={k}><IssueLink id={k}/></Text>])}
      </Inline>},
      {key:'action',content:<Button appearance="subtle" onClick={()=>onInspect(item.key)}>Trace upstream</Button>}
    ]
  }))

  return <Stack space="space.200">
    <Box xcss={detailCard}>
      <Stack space="space.150">
        <Heading size="small">Downstream recall &amp; impact analysis</Heading>
        <Text>Select a suspect raw material or sub-batch to find every downstream lot in this project that depends on it.</Text>
        <Select
          inputId="recall-source-select"
          options={options}
          value={currentOpt}
          placeholder="Select a source lot…"
          onChange={(opt)=>{
            if(opt && !Array.isArray(opt) && typeof opt.value==='string')onSelectKey(opt.value)
          }}
        />
      </Stack>
    </Box>

    {loading&&<Inline space="space.100"><Spinner size="small"/><Text>Tracing downstream recall scope for {selectedKey}…</Text></Inline>}
    {err&&<SectionMessage appearance="warning"><Text>{err}</Text></SectionMessage>}

    {impact&&!loading&&<Stack space="space.200">
      <SectionMessage
        appearance={impact.sourceStatus==='HOLD'&&impact.affectedCount>0?'error':impact.coverage==='PARTIAL'?'warning':'information'}
        title={impact.affectedCount>0
          ? `${impact.affectedCount} downstream lot${impact.affectedCount===1?'':'s'} affected by ${impact.sourceKey}`
          : `No downstream lots depend on ${impact.sourceKey}`}
      >
        <Text>
          Source status: {impact.sourceStatus} · {impact.scannedCount} project lots scanned · {impact.coverage==='PARTIAL'?'Partial coverage':'Complete project scan'}
        </Text>
        {impact.reasons.map(r=><Text key={r}>{why[r]}</Text>)}
        <Text>Review only. Quality staff verify physical inventory before release or recall closure.</Text>
      </SectionMessage>
      {rows.length>0&&<DynamicTable head={head} rows={rows} isFixedSize={false}/>}
    </Stack>}
  </Stack>
}

function LabelBuilderTab({projectKey,lots}:{projectKey:string;lots:BatchOverview[]}){
  const [role,setRole]=useState<'ROOT'|'DERIVED'>('DERIVED')
  const [hold,setHold]=useState(false)
  const [selectedParents,setSelectedParents]=useState<string[]>([])

  const result=buildLabels({projectKey,role,hold,parents:selectedParents})

  const toggleParent=(key:string)=>{
    setSelectedParents(prev=>prev.includes(key)?prev.filter(k=>k!==key):[...prev,key])
  }

  return <Stack space="space.200">
    <Box xcss={detailCard}>
      <Stack space="space.200">
        <Heading size="small">Zero-error Jira label builder (read-only helper)</Heading>
        <Text>LotTrace stays strictly read-only. Pick the lot role, quality status, and declared upstream inputs to generate exact Jira labels with zero syntax mistakes.</Text>

        <Inline space="space.400" shouldWrap>
          <Stack space="space.075">
            <Text weight="semibold">1. Lot role</Text>
            <RadioGroup
              name="lot-role"
              value={role}
              onChange={(e)=>setRole(e.target.value==='ROOT'?'ROOT':'DERIVED')}
              options={[
                {name:'lot-role',value:'DERIVED',label:'Derived batch (uses upstream inputs)'},
                {name:'lot-role',value:'ROOT',label:'Raw material / root input'}
              ]}
            />
          </Stack>
          <Stack space="space.075">
            <Text weight="semibold">2. Quality status</Text>
            <RadioGroup
              name="lot-status"
              value={hold?'HOLD':'OK'}
              onChange={(e)=>setHold(e.target.value==='HOLD')}
              options={[
                {name:'lot-status',value:'OK',label:'OK (lt-ok)'},
                {name:'lot-status',value:'HOLD',label:'Quality hold (lt-hold)'}
              ]}
            />
          </Stack>
        </Inline>

        {role==='DERIVED'&&<Stack space="space.100">
          <Text weight="semibold">3. Declared upstream inputs in {projectKey} (pick 1 to 4)</Text>
          {lots.length===0&&<Text>No existing lots found in this project yet.</Text>}
          <Inline space="space.200" shouldWrap>
            {lots.slice(0,24).map(l=><Checkbox
              key={l.key}
              value={l.key}
              isChecked={selectedParents.includes(l.key)}
              onChange={()=>toggleParent(l.key)}
              label={`${l.key}${l.ownHold?' (Hold)':''}`}
            />)}
          </Inline>
        </Stack>}
      </Stack>
    </Box>

    {result.valid
      ?<SectionMessage appearance="success" title="Valid LotTrace label set">
        <Stack space="space.100">
          <Text>Add these exact labels to your Jira issue in project <Code>{projectKey}</Code>:</Text>
          <CodeBlock text={result.labels.join(' ')} showLineNumbers={false}/>
          <Inline space="space.075" shouldWrap>
            {result.labels.map(l=><Tag key={l} text={l} color={l==='lt-hold'?'redLight':l==='lt-root'?'tealLight':'blueLight'}/>)}
          </Inline>
        </Stack>
      </SectionMessage>
      :<SectionMessage appearance="warning" title="Complete the required inputs">
        {result.errors.map(e=><Text key={e}>{e}</Text>)}
      </SectionMessage>}
  </Stack>
}

function ProjectBoard(){
  const context=useProductContext()
  const projectKey=context?.extension?.project?.key
  const [revision,setRevision]=useState(0)
  const [board,setBoard]=useState<ProjectOverview|null>(null)
  const [err,setErr]=useState<string|null>(null)
  const [loading,setLoading]=useState(true)
  const [selectedRecall,setSelectedRecall]=useState<string>('')
  const [inspectedLot,setInspectedLot]=useState<string|null>(null)
  const reqRef=useRef(0)

  useEffect(()=>{
    if(!projectKey)return
    const ticket=++reqRef.current
    setLoading(true);setErr(null)
    invoke<ProjectOverview|{error:string}>('getProjectBoard').then(reply=>{
      if(ticket!==reqRef.current)return
      const res='body' in reply?(reply as {body:ProjectOverview|{error:string}}).body:reply
      if('error' in res){
        setErr('Open a Jira project with a supported project key.')
        setBoard(null)
      }else{
        setBoard(res)
        setSelectedRecall(prev=>{
          if(prev&&res.lots.some(l=>l.key===prev))return prev
          const firstHold=res.lots.find(l=>l.ownHold)
          return firstHold?.key || res.lots[0]?.key || ''
        })
      }
      setLoading(false)
    }).catch(()=>{
      if(ticket!==reqRef.current)return
      setErr('Jira could not scan this project. Verify read:jira-work access and refresh.')
      setLoading(false)
    })
    return ()=>{reqRef.current++}
  },[projectKey,revision])

  const ledgerHead={
    cells:[
      {key:'key',content:'Lot'},
      {key:'summary',content:'Summary'},
      {key:'role',content:'Role'},
      {key:'verdict',content:'Trace verdict'},
      {key:'inputs',content:'Declared inputs'},
      {key:'blast',content:'Downstream affected'},
      {key:'actions',content:'Actions'}
    ]
  }
  const ledgerRows=(board?.lots||[]).map(l=>({
    key:l.key,
    cells:[
      {key:'key',content:<IssueLink id={l.key}/>},
      {key:'summary',content:<Text>{l.summary||'—'}</Text>},
      {key:'role',content:<RoleLozenge role={l.role}/>},
      {key:'verdict',content:<VerdictLozenge lot={l}/>},
      {key:'inputs',content:<Text>{l.parents.length?l.parents.join(', '):l.role==='ROOT'?'Raw source':'—'}</Text>},
      {key:'blast',content:<Badge appearance={l.affectedCount>0&&l.ownHold?'removed':'default'}>{l.affectedCount}</Badge>},
      {key:'actions',content:<Inline space="space.075">
        <Button appearance="subtle" onClick={()=>setInspectedLot(l.key)}>Trace</Button>
      </Inline>}
    ]
  }))

  return <Box xcss={pageWrap}>
    <Stack space="space.250">
      <Inline spread="space-between" alignBlock="center" shouldWrap>
        <Stack space="space.050">
          <Inline space="space.100" alignBlock="center">
            <Heading size="medium">Project {projectKey||'Quality Board'} · Quality &amp; Recall Board</Heading>
            <Lozenge appearance="inprogress">Read-only · Runs on Atlassian</Lozenge>
          </Inline>
          <Text>Full-project manufacturing lot traceability, downstream recall impact, and two-pass verification.</Text>
        </Stack>
        <Button appearance="primary" isDisabled={loading} onClick={()=>setRevision(r=>r+1)}>
          Refresh board
        </Button>
      </Inline>

      {loading&&<Inline space="space.100"><Spinner size="medium"/><Text>Scanning project lots with two-pass verification…</Text></Inline>}
      {err&&<SectionMessage appearance="warning"><Text>{err}</Text></SectionMessage>}

      {board&&!loading&&<Stack space="space.250">
        <Inline space="space.200" shouldWrap>
          <Box xcss={kpiCard}>
            <Stack space="space.050">
              <Text>Lots scanned</Text>
              <Heading size="large">{board.scannedCount}</Heading>
            </Stack>
          </Box>
          <Box xcss={kpiCard}>
            <Stack space="space.050">
              <Text>Held sources</Text>
              <Inline space="space.100" alignBlock="center">
                <Heading size="large">{board.holdSources}</Heading>
                {board.holdSources>0&&<Lozenge appearance="removed">Hold</Lozenge>}
              </Inline>
            </Stack>
          </Box>
          <Box xcss={kpiCard}>
            <Stack space="space.050">
              <Text>Impacted batches</Text>
              <Inline space="space.100" alignBlock="center">
                <Heading size="large">{board.impactedBatches}</Heading>
                {board.impactedBatches>0&&<Lozenge appearance="removed">Review</Lozenge>}
              </Inline>
            </Stack>
          </Box>
          <Box xcss={kpiCard}>
            <Stack space="space.050">
              <Text>Incomplete / flagged</Text>
              <Inline space="space.100" alignBlock="center">
                <Heading size="large">{board.flaggedBatches}</Heading>
                {board.flaggedBatches>0&&<Lozenge appearance="moved">Partial</Lozenge>}
              </Inline>
            </Stack>
          </Box>
        </Inline>

        {board.holdSources>0&&<SectionMessage
          appearance="error"
          title={`${board.holdSources} held source lot${board.holdSources===1?'':'s'} affecting ${board.impactedBatches} downstream batch${board.impactedBatches===1?'':'es'}`}
        >
          <Text>
            {board.coverage==='PARTIAL'?'Partial project coverage: review flagged items below. ':'All project lots passed two-pass verification. '}
            Results cover only inputs declared in Jira. Quality staff decide whether to release or quarantine batches.
          </Text>
        </SectionMessage>}

        {inspectedLot&&<UpstreamInspector issueKey={inspectedLot} onClose={()=>setInspectedLot(null)}/>}

        {board.lots.length===0
          ?<EmptyState
            header="No LotTrace lots found in this project"
            description="Add LotTrace labels (lt-root, lt-ok, lt-hold, lt-n-1, lt-from-KEY) to Jira issues, or use the Label Builder tab below."
          />
          :<Tabs id="lottrace-board-tabs">
            <TabList>
              <Tab>Recall &amp; Impact</Tab>
              <Tab>Project Batch Ledger ({board.lots.length})</Tab>
              <Tab>Label Builder</Tab>
            </TabList>
            <TabPanel>
              <Box paddingBlockStart="space.200">
                <RecallTab
                  lots={board.lots}
                  selectedKey={selectedRecall}
                  onSelectKey={setSelectedRecall}
                  onInspect={(k)=>setInspectedLot(k)}
                />
              </Box>
            </TabPanel>
            <TabPanel>
              <Box paddingBlockStart="space.200">
                <DynamicTable head={ledgerHead} rows={ledgerRows} isFixedSize={false}/>
              </Box>
            </TabPanel>
            <TabPanel>
              <Box paddingBlockStart="space.200">
                <LabelBuilderTab projectKey={board.projectKey} lots={board.lots}/>
              </Box>
            </TabPanel>
          </Tabs>}

        <Text>Verified · {new Date(board.checkedAt).toUTCString()} · Zero storage · Zero external calls</Text>
      </Stack>}
    </Stack>
  </Box>
}

ForgeReconciler.render(<ProjectBoard/>)
