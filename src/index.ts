import Resolver from '@forge/resolver'
import api,{route} from '@forge/api'
import {analyzeImpact,inspect,scanProject,validKey,validProject,type ProjectLot,type ProjectScanner,type Reader} from './engine'

const readJira:Reader=async (key,signal)=>{
  const response=await api.asUser().requestJira(route`/rest/api/3/issue/${key}?fields=labels,updated`,{method:'GET',signal})
  if(!response.ok){
    if(response.status===401)return {error:'CONSENT_REQUIRED'}
    if(response.status===403||response.status===404)return {error:'UNAVAILABLE'}
    return {error:response.status===429?'RATE_LIMIT':'TRANSIENT'}
  }
  const row=await response.json()
  if(row?.key!==key)return {error:'UNAVAILABLE'}
  const labels:unknown=row?.fields?.labels
  if(!Array.isArray(labels)||!labels.every(l=>typeof l==='string'))return {error:'INVALID_RECORD'}
  return {key,labels,updated:typeof row.fields.updated==='string'?row.fields.updated:''}
}

const scanJiraProject:ProjectScanner=async (project,signal)=>{
  const jql=`project = "${project}" AND labels IS NOT EMPTY ORDER BY key ASC`
  const response=await api.asUser().requestJira(route`/rest/api/3/search/jql`,{
    method:'POST',
    headers:{'Content-Type':'application/json','Accept':'application/json'},
    body:JSON.stringify({jql,maxResults:100,fields:['labels','updated','summary']}),
    signal
  })
  if(!response.ok){
    if(response.status===401)return {error:'CONSENT_REQUIRED'}
    if(response.status===403||response.status===404)return {error:'UNAVAILABLE'}
    return {error:response.status===429?'RATE_LIMIT':'TRANSIENT'}
  }
  const data=await response.json()
  const rawIssues:unknown=data?.issues
  if(!Array.isArray(rawIssues))return {error:'TRANSIENT'}
  const issues:ProjectLot[]=[]
  for(const item of rawIssues){
    if(!item||typeof item.key!=='string')continue
    const labels:unknown=item.fields?.labels
    if(!Array.isArray(labels)||!labels.every((l:unknown)=>typeof l==='string'))continue
    issues.push({
      key:item.key,
      labels,
      updated:typeof item.fields?.updated==='string'?item.fields.updated:'',
      summary:typeof item.fields?.summary==='string'?item.fields.summary:''
    })
  }
  const truncated=Boolean(data?.nextPageToken) || data?.isLast===false
  return {issues,truncated}
}

const resolver=new Resolver()
resolver.define('traceCurrentLot',async ({context})=>{
  const key=context.extension?.issue?.key
  if(!validKey(key))return {error:'BAD_INPUT'}
  return inspect(key,readJira)
})
resolver.define('getProjectBoard',async ({context})=>{
  const projectKey=context.extension?.project?.key
  if(!validProject(projectKey))return {error:'BAD_INPUT'}
  return scanProject(projectKey,scanJiraProject)
})
resolver.define('traceLotByKey',async ({context,payload})=>{
  const projectKey=context.extension?.project?.key
  const key=payload?.issueKey
  if(!validProject(projectKey)||!validKey(key)||key.split('-')[0]!==projectKey)return {error:'BAD_INPUT'}
  return inspect(key,readJira)
})
resolver.define('traceImpactByKey',async ({context,payload})=>{
  const projectKey=context.extension?.project?.key
  const key=payload?.issueKey
  if(!validProject(projectKey)||!validKey(key)||key.split('-')[0]!==projectKey)return {error:'BAD_INPUT'}
  return analyzeImpact(key,scanJiraProject,readJira)
})

export const panel=resolver.getDefinitions()

export async function trace(payload:Record<string,unknown>){
  const key=payload?.issueKey
  if(!validKey(key))return JSON.stringify({error:'BAD_INPUT'})
  const {summary}=await inspect(key,readJira)
  return JSON.stringify({...summary,notice:'Review only. Never authorize shipment. Partial results are provisional. Repeat the check when evidence changes.'})
}

export async function impact(payload:Record<string,unknown>){
  const key=payload?.issueKey
  if(!validKey(key))return JSON.stringify({error:'BAD_INPUT'})
  const summary=await analyzeImpact(key,scanJiraProject,readJira)
  return JSON.stringify({...summary,notice:'Review only. Never authorize shipment or recall completion. Partial results are provisional. Repeat the check when evidence changes.'})
}
