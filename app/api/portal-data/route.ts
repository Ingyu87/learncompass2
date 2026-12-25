import { createHmac,timingSafeEqual } from 'node:crypto'
import admin from 'firebase-admin'
export const runtime='nodejs'
export const dynamic='force-dynamic'
// Upper bounds are service requests, not a promise about the provider invoice.
// Each ticket reserves a full block. Crashes forfeit unspent units.
const services:Record<string,number>={schedule:1400,winter:3500,evaluation:1600,detective:1400,hitl:1600,twenty:1400,typing:1600,story:900,mathrpg:900}
const reply=(status:number,n=0)=>Response.json({units:n},{status,headers:{'cache-control':'no-store'}})
const cooldown=new Map<string,number>()
export async function POST(req:Request) {
 try{
  const app=req.headers.get('x-class-app')||''
  const seed=process.env.PORTAL_APP_SEED?.trim()
  const actual=req.headers.get('x-class-token')||''
  if(!Object.hasOwn(services,app)||seed?.length!==64||!/^[a-f0-9]{64}$/.test(actual))return reply(403)
  const key=createHmac('sha256',seed).update('v1:'+app).digest('hex')
  if(!timingSafeEqual(Buffer.from(actual),Buffer.from(key)))return reply(403)
  if((cooldown.get(app)||0)>Date.now())return reply(429)
  if(!admin.apps.length)admin.initializeApp({credential:admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON||''))})
  const db=admin.firestore(),ref=db.collection('_locks').doc('portal-data-'+app)
  const units=await db.runTransaction(async tx=>{
   const snap=await tx.get(ref)
   const hour=Math.floor(snap.readTime.toMillis()/3600000)
   const buckets:Record<string,number>={}
   for(const [k,v] of Object.entries(snap.data()?.hours||{})){
    if(typeof v!=='number'||!Number.isSafeInteger(v)||v<0||!Number.isSafeInteger(Number(k))||Number(k)>hour)throw Error()
    if(Number(k)>hour-27)buckets[k]=v
   }
   const room=services[app]-Object.values(buckets).reduce((n,v)=>n+v,0)
   if(room<=0)return 0
   const n=Math.min(room,5)
   buckets[hour]=(buckets[hour]||0)+n
   tx.set(ref,{hours:buckets})
   return n
  },{maxAttempts:3})
  if(!units){cooldown.set(app,Date.now()+120000);return reply(429)}
  return reply(200,units)
 }catch{return reply(503)}
}
