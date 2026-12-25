import { createHmac,randomBytes,timingSafeEqual } from 'node:crypto'
import { POST as reserve } from '../ai-budget/route'
export const runtime='nodejs'
export const dynamic='force-dynamic'
export const maxDuration=60
const apps=new Set('results|neis|planner|evaluation|hitl|detective|mathrpg|typing|story|twenty|jobs'.split('|'))
const reply=(status:number,body:object)=>Response.json(body,{status,headers:{'cache-control':'no-store'}})
const unavailable=(status=503)=>reply(status,{error:'요청을 처리할 수 없습니다. 잠시 후 다시 시도하세요.'})
const same=(a:string,b:string)=>/^[0-9a-f]{64}$/.test(a)&&timingSafeEqual(Buffer.from(a),Buffer.from(b))
const cooldown=new Map<string,number>()
export async function POST(req:Request) {
 try {
  const service=req.headers.get('x-class-app')||''
  const seed=process.env.PORTAL_APP_SEED?.trim()
  const secret=process.env.CLASSROOM_BUDGET_SECRET?.trim()
  if(!apps.has(service)||seed?.length!==64||secret?.length!==64)return unavailable(403)
  const expected=createHmac('sha256',seed).update('v1:'+service).digest('hex')
  if(!same(req.headers.get('x-class-token')||'',expected))return unavailable(403)
  if(Number(req.headers.get('content-length'))>3600000)return unavailable(413)
  const {prompt,format,max,pdf,search,permit}=await req.json()
  if(permit===true&&service!=='twenty')return unavailable(403)
  const key=process.env.OPENAI_API_KEY?.trim()
  if(!permit&&!key)return unavailable()
  if(!permit&&(typeof prompt!=='string'||!prompt.trim()||Buffer.byteLength(prompt)>80000))return unavailable(413)
  if(pdf&&(service!=='evaluation'||typeof pdf!=='string'||pdf.length>3300000||!pdf.startsWith('JVBERi0')))return unavailable(413)
  if(search&&service!=='detective')return unavailable(400)
  const tokens=Math.min(8500,Math.max(120,Number.isSafeInteger(max)?max:4200))
  const cost=pdf?'document':search?'research':!permit&&Buffer.byteLength(prompt)<=12000&&tokens<=1800?'short':'long'
  const scope=service+':'+cost
  if((cooldown.get(scope)||0)>Date.now())return unavailable(429)
  // Request contents stay out of the common ledger. No refunds on ambiguous failures.
  const sign=(s:string)=>createHmac('sha256',secret).update(s).digest('hex')
  const raw=['v3',cost,Date.now(),randomBytes(16).toString('hex'),'-',service,'t'].join('|')
  const receipt=await reserve(new Request('https://learncompass2.vercel.app/api/ai-budget',{method:'POST',body:raw,headers:{'x-budget-signature':sign(raw)}}))
  if(!receipt.ok){
   if(receipt.status===429)cooldown.set(scope,Date.now()+30000)
   return unavailable(receipt.status===429?429:503)
  }
  const answer=await receipt.json()
  if(!same(answer.receipt||'',sign('ok|'+raw)))return unavailable()
  if(permit)return reply(200,{allowed:true})
  const input=pdf?[{role:'user',content:[{type:'input_file',filename:'survey.pdf',file_data:'data:application/pdf;base64,'+pdf},{type:'input_text',text:prompt}]}]:prompt
  const opts={model:'gpt-4.1-mini',store:false,max_output_tokens:tokens,input,
   ...(format==='json'&&!search?{instructions:'Respond with a valid JSON object. For an array use the object {"items": [...]} unless a different schema is requested.',text:{format:{type:'json_object'}}}:{}),
   ...(search?{tools:[{type:'web_search'}],max_tool_calls:1,tool_choice:'required',include:['web_search_call.action.sources']}: {})}
  const result=await fetch('https://api.openai.com/v1/responses',{method:'POST',headers:{Authorization:'Bearer '+key,'content-type':'application/json'},redirect:'error',cache:'no-store',body:JSON.stringify(opts),signal:AbortSignal.timeout(50000)})
  if(!result.ok)return unavailable(502)
  const data=await result.json()
  const chunks:string[]=[],sources=new Map<string,string>()
  function add(c:{url?:string,title?:string}){if(c.url?.startsWith('https://'))sources.set(c.url,c.title||sources.get(c.url)||new URL(c.url).hostname)}
  for(const out of data.output||[]){
   if(search)for(const link of out.action?.sources||[])add(link)
   for(const c of out.content||[]){
    if(c.type==='output_text'&&c.text)chunks.push(c.text)
    if(search)for(const annotation of c.annotations||[])add(annotation)
   }
  }
  if(!chunks.length||data.status==='incomplete')return unavailable(502)
  return reply(200,{text:chunks.join('\n'),sources:[...sources].map(([url,title])=>({sourceType:'url',type:'source',url,title}))})
 }catch{return unavailable()}
}
