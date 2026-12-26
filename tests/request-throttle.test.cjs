const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict')
const root=path.join(__dirname,'..')
const ts=require(root+'/node_modules/typescript')
let clock=1000000000000
const seed='a'.repeat(64),secret='b'.repeat(64)
const env={PORTAL_APP_SEED:seed,CLASSROOM_BUDGET_SECRET:secret}
const store=new Map()
let reads=0
const db={collection:()=>({doc:id=>id}),runTransaction:fn=>fn({get:k=>{reads++;return {exists:store.has(k),get:key=>store.get(k)?.[key],data:()=>store.get(k),readTime:{toMillis:()=>clock}}},set:(k,obj)=>store.set(k,obj)})}
function load(file) {
 const code=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText
 const exports={}
 vm.runInNewContext(code,{exports,Request,Response,Buffer,Date:{now:()=>clock},process:{env},require:s=>s==='firebase-admin'?{default:{apps:[1],firestore:()=>db}}:require(s)})
 return exports
}
const post=load('app/api/portal-data/route.ts').POST
function request(s,f=post){
 const token=crypto.createHmac('sha256',seed).update('v1:'+s).digest('hex')
 return f(new Request('https://mock.invalid',{method:'POST',headers:{'x-class-app':s,'x-class-token':token}}))
}
async function run(){
 const per={schedule:120,winter:180,evaluation:120,detective:120,hitl:150,twenty:120,typing:180,story:120,mathrpg:150}
 const daily={schedule:1400,winter:3500,typing:1600,detective:1400,hitl:1600,evaluation:1600,story:900,mathrpg:900,twenty:1400}
 for(const [svc,m] of Object.entries(per)){
  const alt=load('app/api/portal-data/route.ts').POST
  for(let n=0;n<daily[svc];n+=5){
   if(n>0 && n%m===0){
    assert.equal((await request(svc,alt)).status,429)
    let prior=reads;assert.equal((await request(svc,alt)).status,429);assert.equal(reads,prior)
    clock+=60000
   }
   const r=await request(svc); assert.equal(r.status,200);assert.equal((await r.json()).units,5)
  }
  clock+=60000;assert.equal((await request(svc)).status,429)
  clock+=28*3600000;assert.equal((await request(svc)).status,200)
  console.log(svc,m,daily[svc],'OK')
 }
 for(const [scope,max] of Object.entries({world:240,reserve:180,learn:240})){
  let {debitDB}=load('lib/db-budget.ts')
  for(let j=0;j<max;j++)assert.equal(await debitDB(db,scope,1,0,0),true)
  assert.equal(await debitDB(db,scope,1,0,0),false)
  assert.equal(await load('lib/db-budget.ts').debitDB(db,scope,1,0,0),false)
  if(scope==='world')assert.equal(await debitDB(db,scope,2,2,0,'close','f'.repeat(24)),true)
  clock+=60000;assert.equal(await debitDB(db,scope,1,0,0),true)
  console.log(scope,max,'OK')
 }
}
run().catch(e=>{console.error(e);process.exitCode=1})
