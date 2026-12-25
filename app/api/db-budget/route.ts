import {createHmac,timingSafeEqual} from 'node:crypto'
import admin from 'firebase-admin'
import {debitDB} from '@/lib/db-budget'
export const runtime='nodejs'
export const dynamic='force-dynamic'
const reply=(status:number,receipt='')=>Response.json({receipt},{status,headers:{'Cache-Control':'private, no-store'}})
export async function POST(req:Request){
 try{
  const sig=req.headers.get('x-budget-signature')||''
  if(!/^[a-f0-9]{64}$/.test(sig)||Number(req.headers.get('content-length'))>105)return reply(403)
  const raw=await req.text()
  if(!/^db1\|(world|reserve)\|\d{1,5}\|\d{1,5}\|\d{1,5}\|\d{13}\|[0-9a-f]{32}$/.test(raw))return reply(400)
  const [,scope,r,w,d,t]=raw.split('|')
  const key=(scope==='world'?process.env.CLASSROOM_BUDGET_SECRET:process.env.RESERVATION_BUDGET_SECRET)?.trim()
  if(key?.length!==64||Math.abs(Number(t)-Date.now())>20000)return reply(403)
  const sign=(s:string)=>createHmac('sha256',key).update(s).digest('hex')
  if(!timingSafeEqual(Buffer.from(sig),Buffer.from(sign(raw))))return reply(403)
  if(!admin.apps.length)admin.initializeApp({credential:admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON||''))})
  const ok=await debitDB(admin.firestore(),scope,Number(r),Number(w),Number(d))
  return ok?reply(200,sign('ok|'+raw)):reply(429)
 }catch{return reply(503)}
}
