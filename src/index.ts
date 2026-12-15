import Resolver from '@forge/resolver'
import api,{route} from '@forge/api'
import {inspect,validKey,type Reader} from './engine'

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
const resolver=new Resolver()
resolver.define('traceCurrentLot',async ({context})=>{
  const key=context.extension?.issue?.key
  if(!validKey(key))return {error:'BAD_INPUT'}
  return inspect(key,readJira)
})
export const panel=resolver.getDefinitions()
export async function trace(payload:Record<string,unknown>){
  const key=payload?.issueKey
  if(!validKey(key))return JSON.stringify({error:'BAD_INPUT'})
  const {summary}=await inspect(key,readJira)
  return JSON.stringify({...summary,notice:'Review only. Never authorize shipment. Partial results are provisional. Repeat the check when evidence changes.'})
}
