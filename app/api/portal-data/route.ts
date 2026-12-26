import { createHmac,timingSafeEqual } from 'node:crypto'
import admin from 'firebase-admin'
export const runtime='nodejs'
export const dynamic='force-dynamic'
// Upper bounds are service requests, not a promise about the provider invoice.
// Each ticket reserves a full block. Crashes forfeit unspent units.
const services:Record<string,number>={schedule:1400,winter:3500,evaluation:1600,detective:1400,hitl:1600,twenty:1400,typing:1600,story:900,mathrpg:900}
// Prepaid units allocated in one UTC minute, measured by Firestore, across all workers.
const minuteLimit:Record<string,number>={schedule:120,winter:180,evaluation:120,detective:120,hitl:150,twenty:120,typing:180,story:120,mathrpg:150}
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
   const minute=Math.floor(snap.readTime.toMillis()/60000)
   const hour=Math.floor(minute/60)
   const burst=snap.data()?.burst
   if(!Number.isSafeInteger(minute)||minute<0||
      burst!==undefined&&(!burst||!Number.isSafeInteger(burst.minute)||burst.minute>minute||
      !Number.isSafeInteger(burst.count)||burst.count<0||burst.count>minuteLimit[app]))throw Error()
   const count=burst?.minute===minute?burst.count:0
   if(count>=minuteLimit[app])return -1
   const buckets:Record<string,number>={}
   for(const [k,v] of Object.entries(snap.data()?.hours||{})){
    if(typeof v!=='number'||!Number.isSafeInteger(v)||v<0||!Number.isSafeInteger(Number(k))||Number(k)>hour)throw Error()
    if(Number(k)>hour-27)buckets[k]=v
   }
   const room=services[app]-Object.values(buckets).reduce((n,v)=>n+v,0)
   if(room<=0)return 0
   const n=Math.min(room,5,minuteLimit[app]-count)
   buckets[hour]=(buckets[hour]||0)+n
   tx.set(ref,{hours:buckets,burst:{minute,count:count+n}})
   return n
  },{maxAttempts:3})
  if(units===-1){cooldown.set(app,Date.now()+15000);return reply(429)}
  if(!units){cooldown.set(app,Date.now()+120000);return reply(429)}
  return reply(200,units)
 }catch{return reply(503)}
}
