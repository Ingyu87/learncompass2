import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHmac} from 'node:crypto'
import ts from 'typescript'
import * as crypto from 'node:crypto'

const key='world-test'.repeat(7).slice(0,64)
const mac=(raw,k=key)=>createHmac('sha256',k).update(raw).digest('hex')
const fixtures={CLASSROOM_BUDGET_SECRET:key,RESERVATION_BUDGET_SECRET:'r'.repeat(64)}
function local(path,deps={}){
 const src=readFileSync(new URL('../'+path,import.meta.url),'utf8')
 const js=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText
 const out={}
 const only=name=>{if(name==='node:crypto')return crypto; assert.ok(deps[name],name);return deps[name]}
 Function('exports','require','process',js)(out,only,{env:fixtures})
 return out
}
function fixture(){
 const data=new Map()
 // Serial transaction commits emulate the atomic order of concurrent reservations.
 let queue=Promise.resolve(),now=Date.now()
 const snap=ref=>({exists:data.has(ref),get:k=>data.get(ref)?.[k],data:()=>data.get(ref),readTime:{toMillis:()=>now}})
 const db={collection:()=>({doc:k=>k}),getAll:async(...refs)=>refs.map(snap),
   runTransaction:fn=>queue=queue.then(()=>fn({get:snap,set:(k,v)=>data.set(k,structuredClone(v))}))}
 const budget=local('lib/db-budget.ts')
 const {POST}=local('app/api/db-budget/route.ts',{'firebase-admin':{apps:[{}],firestore:()=>db},'@/lib/db-budget':budget})
 const call=async(raw,signature=mac(raw))=>POST(new Request('https://unit.invalid/db-budget',{method:'POST',headers:{'x-budget-signature':signature},body:raw}))
 function seed(values){
  const rows=[[Math.floor(now/3600000),...values]]
  data.set('db1-world',{buckets:rows.map(values=>({values})),seal:mac('db1:world'+JSON.stringify(rows))})
 }
 const op=(kind,id)=>budget.debitDB(db,'world',...budget.controlCosts[kind].slice(0,3),kind,id.toString(16).padStart(24,'0'))
 const normal=()=>budget.debitDB(db,'world',1,0,0)
 const totals=async()=> (await budget.dbTotals(db)).world
 return {seed,op,normal,totals,data,call,budget,db,advance:()=>now+=26*3600000}
}
test('same world counter, independent close/status/stop allowances and strict rolling total',async()=>{
 const f=fixture()
 f.seed([22911,2936,1000,2143])
 assert.equal(await f.normal(),true)
 assert.equal(await f.normal(),false)
 assert.equal(await f.budget.debitDB(f.db,'world',0,1,0),false)
 for(const [kind,count] of [['status',12],['close',32],['stop',12]]){
  const result=await Promise.all(Array.from({length:count+8},(_,i)=>f.op(kind,i)))
  assert.equal(result.filter(Boolean).length,count)
 }
 const {read,write,del,requests}=await f.totals()
 assert.deepEqual([read,write,del,requests],[23000,3000,1000,2200])
 assert.equal(await f.op('stop',77),false)
 f.advance()
 assert.equal(await f.op('stop',78),true)
 assert.equal((await f.totals()).requests,1)
})
test('read / write / request cap alone protects its own reserve and old full ledgers stay capped',async()=>{
 for(const [seed,charge] of [[[22912,0,0,200],[1,0,0]],[[1,2936,0,200],[0,1,0]],[[1,0,0,2144],[1,0,0]]]){
  const f=fixture();f.seed(seed)
  assert.equal(await f.budget.debitDB(f.db,'world',...charge),false)
  assert.equal(await f.op('close',100),true)
  assert.equal(await f.op('stop',101),true)
  assert.equal(await f.op('status',102),true)
 }
 const f=fixture();f.seed([23000,3000,1000,2200])
 assert.equal(await f.op('close',300),false)
 assert.equal(await f.op('stop',301),false)
})
test('only the fixed world costs qualify, stale revision bound and ledger mismatch rejected',async()=>{
 const f=fixture();f.seed([1,0,0,2144])
 assert.equal(await f.op('close',42),true)
 assert.equal(await f.op('close',42),true)
 assert.equal(await f.op('close',42),false)
 assert.equal(await f.op('close',43),true)
 assert.equal(await f.budget.debitDB(f.db,'world',1,0,0,'close','a'.repeat(24)),false)
 assert.equal(await f.budget.debitDB(f.db,'reserve',1,0,0,'stop','a'.repeat(24)),false)
 f.data.get('db1-world').control[0].values[2]='b'.repeat(24)
 assert.equal(await f.op('stop',11),false)
})
test('legacy db1 and explicit db2 reservations, invalid or expired control requests carry no charge',async()=>{
 const f=fixture(),n='1'.repeat(32),ticket='2'.repeat(24)
 const now=Date.now(), normal='db1|world|1|0|0|'+now+'|'+n
 const stop='db2|world|stop|'+ticket+'|'+now+'|'+n
 assert.equal((await f.call(normal)).status,200)
 assert.equal((await f.call(stop.replace('stop','resume'))).status,400)
 assert.equal((await f.call(stop.replace('world','reserve'))).status,400)
 assert.equal((await f.call(stop.replace(String(now),String(now-30000)))).status,403)
 assert.equal((await f.call(stop,'0'.repeat(64))).status,403)
 const result=await f.call(stop)
 assert.equal(result.status,200)
 assert.equal((await result.json()).receipt,mac('ok|'+stop))
 assert.equal((await f.totals()).requests,2)
})
