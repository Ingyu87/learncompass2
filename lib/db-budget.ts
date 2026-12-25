import {createHmac} from 'node:crypto'
import type {Firestore} from 'firebase-admin/firestore'
// Rolling 26 hourly buckets cover KST and even a 25-hour Pacific quota day.
const limits:Record<string,number[]>={world:[23000,3000,1000,2200],reserve:[28000,3000,1000,2200],learn:[21000,2200,1000,2400]}
const blocked=new Map<string,number>()
export async function debitDB(db:Firestore,scope:string,r:number,w:number,d:number):Promise<boolean>{
 const key=process.env.CLASSROOM_BUDGET_SECRET?.trim()
 if(key?.length!==64||!Object.prototype.hasOwnProperty.call(limits,scope))return false
 const charge=[r,w,d,1],cap=limits[scope]
 if(!charge.every((v,i)=>Number.isSafeInteger(v)&&v>=0&&v<=cap[i])||r+w+d===0)return false
 const tag=[scope,r,w,d].join(':')
 if((blocked.get(tag)||0)>Date.now())return false
 const sign=(data:number[][])=>createHmac('sha256',key).update('db1:'+scope+JSON.stringify(data)).digest('hex')
 const ref=db.collection('_locks').doc('db1-'+scope)
 try{
  const ok=await db.runTransaction(async tx=>{
   const snap=await tx.get(ref)
   const hour=Math.floor(snap.readTime.toMillis()/3600000)
   const old:number[][]=snap.exists?snap.get('buckets')?.map((x:any)=>x.values):[]
   if(!Array.isArray(old)||old.length>26||snap.exists&&snap.get('seal')!==sign(old))return false
   if(old.some(row=>row.length!==5||row[0]>hour||!row.every(x=>Number.isSafeInteger(x)&&x>=0)))return false
   const buckets=old.filter(row=>row[0]>hour-26)
   if(charge.some((x,i)=>x+buckets.reduce((n,row)=>n+row[1+i],0)>cap[i]))return false
   let cur=buckets.find(v=>v[0]===hour)
   if(!cur){cur=[hour,0,0,0,0];buckets.push(cur)}
   for(let i=0;i<4;i++)cur[i+1]+=charge[i]
   tx.set(ref,{buckets:buckets.map(values=>({values})),seal:sign(buckets)})
   return true
  },{maxAttempts:3})
  if(!ok&&blocked.size<128)blocked.set(tag,Date.now()+300000)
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
