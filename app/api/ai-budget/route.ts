import {createHmac, timingSafeEqual} from 'node:crypto'
import admin from 'firebase-admin'
export const runtime='nodejs'
export const dynamic='force-dynamic'

// Only server-to-server messages containing a fixed price tier, time and nonce.
// Neither classroom content nor user identifiers are accepted or logged here.
const charge:Record<string,number>={short:60,long:180,image:600,tooLarge:6001}
const ceiling=6000
const exhausted=new Map<string,string>()
function dayAt(ms:number){return new Date(ms+9*3600000).toISOString().slice(0,10)}
const fail=(status:number)=>Response.json({ok:false},{status,headers:{'Cache-Control':'private,no-store'}})
export async function POST(req:Request){
 try {
  const secret=process.env.CLASSROOM_BUDGET_SECRET?.trim()
  if(!secret||secret.length!==64)return fail(503)
  const signature=req.headers.get('x-budget-signature')||''
  if(!/^[a-f0-9]{64}$/.test(signature)||Number(req.headers.get('content-length'))>100)return fail(403)
  const raw=await req.text()
  if(!/^v1\|(short|long|image|init|probe|tooLarge)\|\d{13}\|[0-9a-f]{32}$/.test(raw))return fail(400)
  const sign=(s:string)=>createHmac('sha256',secret).update(s).digest('hex')
  if(!timingSafeEqual(Buffer.from(signature),Buffer.from(sign(raw))))return fail(403)
  const [,kind,stamp]=raw.split('|')
  if(Math.abs(Date.now()-Number(stamp))>20000)return fail(403)
  if(exhausted.get(kind)===dayAt(Date.now()))return fail(429)
  if(!admin.apps.length)admin.initializeApp({credential:admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON||''))})
  const db=admin.firestore()
  const ref=db.collection('_locks').doc('classroom-paid-usage-v1')
  const result=await db.runTransaction(async tx=>{
    const snap=await tx.get(ref)
    const now=snap.readTime.toMillis(),day=dayAt(now)
    if(Math.abs(now-Number(stamp))>20000||day!==dayAt(Number(stamp)))return false
    // Never recreate a lost or damaged counter during an ordinary request.
    if(!snap.exists){
      if(kind!=='init')return false
      // Set aside a safety allowance on the installation day for pre-deploy tests.
      const spent=1500
      tx.create(ref,{day,spent,seal:sign('ledger|'+day+'|'+spent)})
      return {day,spent}
    }
    const d=snap.data()!
    if(typeof d.day!=='string'||day<d.day||!Number.isSafeInteger(d.spent)||d.spent<0||d.spent>ceiling||d.seal!==sign('ledger|'+d.day+'|'+d.spent))return false
    const used=day===d.day?d.spent:0
    if(kind==='init'||kind==='probe')return {day,spent:used}
    const spent=used+charge[kind]
    if(!Number.isSafeInteger(spent)||spent>ceiling)return {day,spent:used,refused:true}
    tx.update(ref,{day,spent,seal:sign('ledger|'+day+'|'+spent)})
    return {day,spent}
  },{maxAttempts:5})
  if(!result)return fail(429)
  if('refused' in result){exhausted.set(kind,result.day);return fail(429)}
  if(charge[kind] && result.spent>=ceiling-599){
    for(const level of ['short','long','image'])if(result.spent+charge[level]>ceiling)exhausted.set(level,result.day)
  }
  return Response.json({receipt:sign('ok|'+raw),...(['probe','init'].includes(kind)?result:{})},{headers:{'Cache-Control':'private,no-store'}})
 }catch{return fail(503)}
}
