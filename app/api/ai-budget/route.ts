import {createHmac,timingSafeEqual} from 'node:crypto'
import admin from 'firebase-admin'
import {dbTotals} from '@/lib/db-budget'
export const runtime='nodejs'
export const dynamic='force-dynamic'
const charge:Record<string,number>={short:60,long:180,image:600,document:1500,research:480,tooLarge:6001}
const ceiling=6000,imageLimit=3600
const dayAt=(ms:number)=>new Date(ms+32400000).toISOString().slice(0,10)
const reply=(status:number,body:object)=>Response.json(body,{status,headers:{'Cache-Control':'private,no-store'}})
const fail=(n:number,reason='unavailable')=>reply(n,{ok:false,reason})
const full=new Map<string,string>()
type Policy={halted?:string[],paused:boolean,imagesPaused:boolean,classOnly:boolean,images:number,
  closed:Record<string,number>,usage:Record<string,number>}
function clean():Policy{return {paused:false,imagesPaused:false,classOnly:false,images:0,closed:{},usage:{}}}
function pack(p:Policy){return JSON.stringify([p.paused,p.imagesPaused,p.classOnly,p.images,
 Object.entries(p.closed).sort(),Object.entries(p.usage).sort(),...(p.halted?[p.halted.slice().sort()]:[])])}
const messages=[
 /^v3\|(short|long|image|document|research)\|\d{13}\|[0-9a-f]{32}\|(-|cl1\.[a-f0-9]{24}\.[a-f0-9]{24}\.\d{13}\.\d{13}\.[a-f0-9]{64})\|(classroom|reading|world|learn|quest|compare|data|korean|form|results|neis|planner|evaluation|hitl|detective|mathrpg|typing|story|twenty|jobs)\|(s|t)$/,
 /^v1\|(short|long|image|probe|init|tooLarge)\|\d{13}\|[0-9a-f]{32}$/,
 /^ops1\|(status|stop|resume|imagesOff|imagesOn|classOnly|open|(?:allow|halt)-(?:classroom|reading|world|learn|quest|compare|data|korean|form|results|neis|planner|evaluation|hitl|detective|mathrpg|typing|story|twenty|jobs)|close-[a-f0-9]{24})\|\d{13}\|[0-9a-f]{32}$/,
 /^v2\|(short|long|image)\|\d{13}\|[0-9a-f]{32}\|(-|cl1\.[a-f0-9]{24}\.[a-f0-9]{24}\.\d{13}\.\d{13}\.[a-f0-9]{64})$/
]
export async function POST(req:Request){
 try{
  const key=process.env.CLASSROOM_BUDGET_SECRET?.trim()
  if(key?.length!==64)return fail(503)
  const sign=(s:string)=>createHmac('sha256',key).update(s).digest('hex')
  const signature=req.headers.get('x-budget-signature')||''
  if(!/^[a-f0-9]{64}$/.test(signature)||Number(req.headers.get('content-length'))>256)return fail(403)
  const raw=await req.text()
  if(!messages.some(r=>r.test(raw)))return fail(400)
  if(!timingSafeEqual(Buffer.from(signature),Buffer.from(sign(raw))))return fail(403)
  const [version,kind,stamp,,pass,service,role]=raw.split('|')
  const ops=version==='ops1',cost=charge[kind]||0
  if(Math.abs(Date.now()-Number(stamp))>20000)return fail(403)
  if(cost&&full.get(kind)===dayAt(Date.now()))return fail(429,'daily')
  const signed=pass&&pass!=='-'?pass.split('.'):[]
  const [,room,student,expires,issued,mac]=signed
  if(room&&(sign(signed.slice(0,5).join('.'))!==mac||Number(expires)-Number(issued)>3000000||Number(expires)<=Number(issued)))return fail(403,'lesson')
  if(!admin.apps.length)admin.initializeApp({credential:admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON||''))})
  const db=admin.firestore()
  const ref=db.collection('_locks').doc('classroom-paid-usage-v1')
  const result=await db.runTransaction(async tx=>{
   const snap=await tx.get(ref),now=snap.readTime.toMillis(),day=dayAt(now)
   if(Math.abs(now-Number(stamp))>20000||day!==dayAt(Number(stamp)))throw Error()
   const stored=snap.data()
   // Ordinary requests must never recreate a missing or malformed ledger.
   if(!stored||typeof stored.day!=='string'||day<stored.day||!Number.isSafeInteger(stored.spent)||
      stored.spent<0||stored.spent>ceiling||stored.seal!==sign('ledger|'+stored.day+'|'+stored.spent))throw Error()
   const p:Policy=stored.policy||clean()
   if(stored.policy&&stored.policySeal!==sign('policy|'+stored.day+'|'+stored.spent+'|'+pack(p)))throw Error()
   let spent=stored.day===day?stored.spent:0
   if(stored.day!==day){p.usage={};p.images=0}
   else if(!stored.policy)p.images=Math.min(imageLimit,Math.floor(spent/600)*600)
   for(const k of Object.keys(p.closed))if(p.closed[k]<now-3000000)delete p.closed[k]
   const halted=new Set(p.halted||[])
   if(ops){
    if(kind.startsWith('halt-'))halted.add(kind.slice(5))
    if(kind.startsWith('allow-'))halted.delete(kind.slice(6))
    p.halted=Array.from(halted)
    if(kind==='stop'||kind==='resume')p.paused=kind==='stop'
    if(kind==='imagesOff'||kind==='imagesOn')p.imagesPaused=kind==='imagesOff'
    if(kind==='open'||kind==='classOnly')p.classOnly=kind==='classOnly'
    if(kind.startsWith('close-'))p.closed[kind.slice(6)]=now
   }else if(cost){
    if(halted.has(service)||p.paused||kind==='image'&&p.imagesPaused)return {reason:'paused'}
    if((version==='v2'||role==='s')&&p.classOnly&&!room)return {reason:'lesson'}
    if(room&&(Number(expires)<=now||Number(issued)>now+15000||Number(issued)<=(p.closed[room]||0)))return {reason:'lesson'}
    if(spent+cost>ceiling||kind==='image'&&p.images+cost>imageLimit)return {reason:'daily',day}
    if(room){
     const counter=(id:string,n:number,limit:number)=>{
      const k=sign('usage|'+day+'|'+id).slice(0,32)
      const next=(p.usage[k]||0)+n
      if(next>limit)return false
      p.usage[k]=next;return true
     }
     if(!counter('room'+room,cost,4800)||
        !counter('student'+student,1,6)||kind==='image'&&!counter('picture'+student,1,1))return {reason:'allowance'}
    }
    spent+=cost
    if(kind==='image')p.images+=cost
   }
   if(cost||ops&&kind!=='status'){
    tx.update(ref,{day,spent,seal:sign('ledger|'+day+'|'+spent),policy:p,
     policySeal:sign('policy|'+day+'|'+spent+'|'+pack(p))})
   }
   return {day,spent,ceiling,images:p.images,imageLimit,halted:Array.from(halted),paused:p.paused,imagesPaused:p.imagesPaused,classOnly:p.classOnly}
  },{maxAttempts:5})
  if(result.reason){
   if(result.reason==='daily'&&result.day&&cost<=600)full.set(kind,result.day)
   return fail(429,result.reason)
  }
  if(result.spent!==undefined&&result.day){
   for(const k of ['short','long','image'])if(result.spent+charge[k]>ceiling||
     k==='image'&&Number(result.images)+600>imageLimit)full.set(k,result.day)
  }
  const receipt=sign('ok|'+raw)
  if(ops)return reply(200,{receipt,...result,...(kind==='status'?{db:await dbTotals(db)}:{})})
  return reply(200,{receipt,...(cost?{}:{day:result.day,spent:result.spent})})
 }catch{return fail(503)}
}
