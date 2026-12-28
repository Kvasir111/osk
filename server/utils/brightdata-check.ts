import type { SupabaseClient } from '@supabase/supabase-js'
import type { CheckReason } from '../../shared/types'
export class RetailCheckError extends Error {
  constructor(message: string, readonly reason: CheckReason = 'provider') { super(message) }
}
const api='https://api.brightdata.com/datasets/v3/'
interface Options {
  label:string
  migration:string
  rpc:'reserve_home_depot_check'|'reserve_amazon_price_check'
  table:'home_depot_checks'|'amazon_price_checks'
  product:string|null
  zipcode:string
  dataset:string
  input:Record<string,unknown>
  fields:string[]
  validate:(record:any)=>unknown
}
// Shared durable provider protocol: reserve, trigger once, persist, poll, cache.
export async function brightDataObservation(db:SupabaseClient,options:Options) {
  const configured = Number(process.env.BRIGHTDATA_MONTHLY_LIMIT || 3000)
  const limit = Number.isInteger(configured) && configured > 0 ? Math.min(configured,4000) : 0
  const { data: reservation, error } = await db.rpc(options.rpc, { product: options.product, zip: options.zipcode, monthly_limit: limit })
  if (error) throw new RetailCheckError(`${options.label} usage protection is unavailable. Apply ${options.migration} before enabling checks.`)
  if (!reservation) throw new RetailCheckError(`${options.label} monthly check allowance reached. Previous prices were kept.`)
  const job = reservation.job
  const signal = AbortSignal.timeout(300000)
  async function request(path: string, body?: unknown) {
    const response = await fetch(api + path, { method: body ? 'POST' : 'GET', redirect:'error',
      headers: { Authorization: `Bearer ${process.env.BRIGHTDATA_API_KEY}`, 'Content-Type':'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.any([signal,AbortSignal.timeout(20000)]) })
    if (!response.ok) throw new RetailCheckError(`${options.label} provider is unavailable or its free allowance is exhausted. Previous prices were kept.`)
    const reader=response.body?.getReader(); if(!reader) throw new RetailCheckError(`Empty ${options.label} response`)
    const chunks:Uint8Array[]=[];let size=0
    try { for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>2*1024*1024)throw new RetailCheckError(`${options.label} response was too large`);chunks.push(value)} }
    finally {await reader.cancel().catch(()=>{})}
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  }
  if (!job.result) {
    if (reservation.start) {
      const triggered = await request(`trigger?dataset_id=${options.dataset}`, { input:[options.input], limit_per_input:1 })
      if (!/^sd_[a-zA-Z0-9]+$/.test(triggered.snapshot_id || '')) throw new RetailCheckError(`${options.label} did not accept the check.`)
      const saved = await db.from(options.table).update({snapshot_id:triggered.snapshot_id}).eq('id',job.id)
      if (saved.error) throw new RetailCheckError(`Could not save the ${options.label} check. No new lookup will be started today.`)
      job.snapshot_id=triggered.snapshot_id
    }
    if (!/^sd_[a-zA-Z0-9]+$/.test(job.snapshot_id || '')) throw new RetailCheckError(`A ${options.label} lookup is already starting or could not be confirmed. Retry later; no duplicate lookup was started.`)
    for (;;) {
      const progress=await request(`progress/${job.snapshot_id}`)
      if(progress.status==='ready')break
      if(!['running','starting'].includes(progress.status))throw new RetailCheckError(`${options.label} could not finish this check. Previous prices were kept.`)
      await new Promise<void>((resolve,reject)=>{
        const aborted=()=>{clearTimeout(timer);reject(new RetailCheckError(`${options.label} check timed out. Retry to resume the saved lookup.`))}
        const timer=setTimeout(()=>{signal.removeEventListener('abort',aborted);resolve()},5000)
        signal.addEventListener('abort',aborted,{once:true});if(signal.aborted)aborted()
      })
    }
    let records=await request(`snapshot/${job.snapshot_id}?format=json`)
    // A finished job can take a little longer to become downloadable.
    for(let tries=0;tries<6 && !Array.isArray(records) && /building|running|not ready/i.test(`${records?.status} ${records?.message}`);tries++) {
      await new Promise(resolve=>setTimeout(resolve,5000))
      records=await request(`snapshot/${job.snapshot_id}?format=json`)
    }
    if(!Array.isArray(records)||records.length!==1)throw new RetailCheckError(`${options.label} did not return one exact product.`)
    // Validate before caching. Never turn an error record into verified history.
    options.validate(records[0])
    // Keep only pricing/identity evidence, not public reviews or unrelated data.
    job.result=Object.fromEntries(options.fields.filter(key=>records[0][key]!==undefined).map(key=>[key,records[0][key]]))
    job.checked_at=new Date().toISOString()
    const saved=await db.from(options.table).update({result:job.result,checked_at:job.checked_at}).eq('id',job.id)
    if(saved.error)throw new RetailCheckError(`Could not save the ${options.label} observation.`)
  }
  options.validate(job.result)
  return {record:job.result,checked_at:job.checked_at as string}
}
