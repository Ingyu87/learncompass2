import {createHmac} from 'node:crypto'
import type {Firestore} from 'firebase-admin/firestore'
// Rolling 26 hourly buckets cover KST and even a 25-hour Pacific quota day.
const limits:Record<string,number[]>={world:[23000,3000,1000,2200],reserve:[28000,3000,1000,2200],learn:[21000,2200,1000,2400]}
// These allocations are carved out of world, never added to the rolling limit.
// A close includes both authority reads, closing the room and acknowledging the AI stop.
export const controlCosts={
 close:[2,2,0,1], status:[1,0,0,1], stop:[1,0,0,1]
} as const
type Control=keyof typeof controlCosts
const controlLimits:Record<Control,number>={close:32,status:12,stop:12}
const controls=Object.keys(controlLimits) as Control[]
const held=limits.world.map((_,i)=>controls.reduce((n,k)=>n+controlLimits[k]*controlCosts[k][i],0))
type Entry=[number,Control,string]
const blocked=new Map<string,number>()
const minuteLimit:Record<string,number>={world:240,reserve:180,learn:240}
const pauseUntil=new Map<string,number>()
export async function debitDB(db:Firestore,scope:string,r:number,w:number,d:number,
 control?:Control,ticket=''):Promise<boolean>{
 const key=process.env.CLASSROOM_BUDGET_SECRET?.trim()
 if(key?.length!==64||!Object.prototype.hasOwnProperty.call(limits,scope))return false
 const charge=[r,w,d,1],cap=limits[scope]
 if(!charge.every((v,i)=>Number.isSafeInteger(v)&&v>=0&&v<=cap[i])||r+w+d===0)return false
 if(control!==undefined&&(scope!=='world'||!controls.includes(control)||!/^[0-9a-f]{24}$/.test(ticket)||
    charge.some((x,i)=>x!==controlCosts[control][i])))return false
 const tag=[scope,r,w,d].join(':')
 if(!control&&Math.max(blocked.get(tag)||0,pauseUntil.get(scope)||0)>Date.now())return false
 const sign=(data:number[][])=>createHmac('sha256',key).update('db1:'+scope+JSON.stringify(data)).digest('hex')
 const signControl=(data:number[][],list:Entry[])=>createHmac('sha256',key)
   .update('db2:'+scope+JSON.stringify([data,list])).digest('hex')
 const ref=db.collection('_locks').doc('db1-'+scope)
 try{
  const ok=await db.runTransaction(async tx=>{
   const snap=await tx.get(ref)
   const minute=Math.floor(snap.readTime.toMillis()/60000)
   const hour=Math.floor(minute/60)
   const burst=snap.exists?snap.get('burst'):undefined
   if(!Number.isSafeInteger(minute)||minute<0)return false
   if(burst!==undefined&&(!burst||!Number.isSafeInteger(burst.minute)||burst.minute>minute||
      !Number.isSafeInteger(burst.count)||burst.count<0||burst.count>minuteLimit[scope]))return false
   const count=burst?.minute===minute?burst.count:0
   // Reserved operations still debit the signed rolling ledger and retain their own caps.
   if(!control&&count>=minuteLimit[scope])return 'burst'
   const old:number[][]=snap.exists?snap.get('buckets')?.map((x:any)=>x.values):[]
   if(!Array.isArray(old)||old.length>26||snap.exists&&snap.get('seal')!==sign(old))return false
   if(old.some(row=>row.length!==5||row[0]>hour||!row.every(x=>Number.isSafeInteger(x)&&x>=0)))return false
   const buckets=old.filter(row=>row[0]>hour-26)
   const next=charge.map((x,i)=>x+buckets.reduce((n,row)=>n+row[1+i],0))
   if(next.some((x,i)=>x>cap[i]))return false
   let used:Entry[]=[]
   if(scope==='world'){
    // Old, five-column buckets and the public totals keep their format. Only a
    // genuinely reserved operation creates an extra entry (at most 56 records).
    const entries:Entry[]=snap.exists&&snap.get('control')!==undefined?
      snap.get('control').map((x:{values:Entry})=>x.values):[]
    if(!Array.isArray(entries)||entries.length>held[3]||
       snap.exists&&(entries.length||snap.get('controlSeal')!==undefined)&&snap.get('controlSeal')!==signControl(old,entries))return false
    if(entries.some(row=>!Array.isArray(row)||row.length!==3||!Number.isSafeInteger(row[0])||row[0]>hour||
       !controls.includes(row[1])||!/^[0-9a-f]{24}$/.test(row[2])))return false
    used=entries.filter(row=>row[0]>hour-26)
    const needed=next.some((x,i)=>x-used.reduce((n,row)=>n+controlCosts[row[1]][i],0)>cap[i]-held[i])
    if(needed){
     if(!control||used.filter(row=>row[1]===control).length>=controlLimits[control])return false
     // A stale lesson revision cannot consume all the other teachers' allowance.
     if(control==='close'&&used.filter(row=>row[1]===control&&row[2]===ticket).length>=2)return false
     used.push([hour,control,ticket])
    }
   }
   let cur=buckets.find(v=>v[0]===hour)
   if(!cur){cur=[hour,0,0,0,0];buckets.push(cur)}
   for(let i=0;i<4;i++)cur[i+1]+=charge[i]
   tx.set(ref,{burst:{minute,count:control?count:count+1},buckets:buckets.map(values=>({values})),seal:sign(buckets),
     ...(used.length?{control:used.map(values=>({values})),controlSeal:signControl(buckets,used)}:{})})
   return true
  },{maxAttempts:3})
  if(ok==='burst'){pauseUntil.set(scope,Date.now()+15000);return false}
  if(!ok&&!control&&blocked.size<128)blocked.set(tag,Date.now()+300000)
  return ok
 }catch{return false}
}

export async function dbTotals(db:Firestore){
 const scopes=Object.keys(limits)
 const snaps=await db.getAll(...scopes.map(k=>db.collection('_locks').doc('db1-'+k)))
 return Object.fromEntries(snaps.map((snap,i)=>{
  const hour=Math.floor(snap.readTime.toMillis()/3600000)
  const rows=(snap.data()?.buckets||[]).map((b:{values:number[]})=>b.values).filter((v:number[])=>v[0]>hour-26)
  const [read,write,del,requests]=[1,2,3,4].map(j=>rows.reduce((n:number,v:number[])=>n+v[j],0))
  return [scopes[i],{read,write,del,requests,requestLimit:limits[scopes[i]][3],limits:limits[scopes[i]].slice(0,3)}]
 }))
}
