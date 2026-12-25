
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import ts from 'typescript';

// In-memory Firestore fixture. Only the route source is loaded, never project settings.
function fixture() {
  const store = new Map();
  const charges = [];
  let allowed = true;
  let tick = Date.UTC(2026, 0, 1);
  function reference(name, id=crypto.randomUUID()) {
    const key = name + '/' + id;
    const ref = {
      id,
      get: async () => {
        const item = store.get(key);
        return { id, exists: !!item, ref, get: k=>item?.[k], data: ()=>item };
      },
      create: async data => {
        if(store.has(key))throw Object.assign(new Error('Already exists'),{code:6});
        store.set(key,data);
      },
      set: async data => store.set(key,data),
      update: async data => store.set(key,{...store.get(key),...data}),
      delete: async () => store.delete(key),
    };
    return ref;
  }
  function collection(name) {
    const conditions=[];
    let count=Infinity, start;
    return {
      doc:id=>reference(name,id),
      where(field,op,value) { conditions.push(row=>op==='=='?row[field]===value:row[field]?.toMillis()>Number(value));return this; },
      orderBy(){return this},
      limit(n){count=n;return this},
      startAfter(row){start=row.id;return this},
      async get() {
        const all=Array.from(store.entries()).filter(([key,row])=>key.startsWith(name+'/') && conditions.every(f=>f(row)))
          .sort((a,b)=>(b[1].timestamp?.toMillis()||0)-(a[1].timestamp?.toMillis()||0));
        const i=start?1+all.findIndex(([key])=>key===name+'/'+start):0;
        const docs=await Promise.all(all.slice(i,i+count).map(([key])=>reference(name,key.split('/')[1]).get()));
        return {docs,size:docs.length};
      },
    };
  }
  const db={
    collection,
    getAll:(...refs)=>Promise.all(refs.map(ref=>ref.get())),
    runTransaction:async callback=>callback({get:ref=>ref.get(),update:(ref,row)=>ref.update(row),set:(ref,row)=>ref.set(row)}),
  };
  const admin={apps:[{}],firestore:Object.assign(()=>db,{FieldValue:{serverTimestamp:()=>{
    const now=++tick;
    return {toDate:()=>new Date(now),toMillis:()=>now};
  }}})};
  const mocks={
    'next/server':{NextResponse:{json:(body,options)=>({body,status:options?.status??200})}},
    'node:crypto':crypto,
    'firebase-admin':admin,
    '@/lib/db-budget':{debitDB:async(_db,...amount)=>{charges.push(amount);return allowed}},
  };
  const source=readFileSync(new URL('../app/api/conversations/route.ts',import.meta.url),'utf8');
  const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
  const exports={};
  runInNewContext(js,{exports,require:n=>mocks[n],Buffer,console,process:{env:new Proxy({},{get:()=>'mock-teacher'})}});
  const send=(body,token='')=>exports.POST({headers:{get:()=>'Bearer '+token},json:async()=>body});
  return {store,charges,send,deny:()=>{allowed=false}};
}

test('30명이 함께 접속해도 수업 자료를 한 번만 읽고 질문은 해당 탭에서 확인한다', async()=>{
  const {store,charges,send,deny}=fixture();
  store.set('conversations/A',{type:'knowledge',selected:true,knowledge_title:'바람'});
  store.set('conversations/B',{type:'knowledge',selected:false,knowledge_title:'구름'});
  const results=await Promise.all(Array.from({length:30},()=>send({action:'listPublic'})));
  assert.ok(results.every(r=>r.body.conversations?.[0]?.id==='A'));
  assert.equal(charges.length,1);
  const login=await send({action:'teacherLogin',code:'mock-teacher'});
  assert.equal(login.status,200);
  const token=login.body.token;
  const check=crypto.randomUUID();
  const student={student_name:'28',check};
  const draft={...student,action:'createStudent',knowledge_reference_id:'A',knowledge_title:'바람'};
  const question={...draft,question:'바람은 왜 불까요?',requestId:crypto.randomUUID()};
  const id=(await send(question)).body.conversation.id;
  const selected=await send({action:'teacherSelect',id:'B',selected:true},token);
  assert.equal(selected.status,200);
  assert.equal((await send({action:'listPublic'})).body.conversations[0].id,'B');
  const answer={teacher_approved:true,ai_response:'공기가 이동해요.'};
  assert.equal((await send({action:'teacherUpdate',id,updates:answer},token)).status,200);
  assert.equal((await send(question)).body.conversation.ai_response,answer.ai_response);
  const poll={action:'checkAnswers',ids:[id],...student};
  const approved=await send(poll);
  assert.equal(approved.body.conversations[0].ai_response,answer.ai_response);
  assert.equal(approved.body.conversations[0].knowledge_reference_id,'A');
  assert.equal((await send({...poll,check:crypto.randomUUID()})).body.conversations.length,0);
  const essay={...draft,type:'essay',student_essay:'초안',essay_submitted:true};
  const first=await send(essay);
  const retry=await send({...essay,student_essay:'고친 글'});
  assert.equal(first.body.conversation.id,retry.body.conversation.id);
  assert.equal((await send({...student,action:'getMine'})).body.conversations.length,2);
  const full=await send({action:'teacherList'},token);
  const next=await send({action:'teacherList',after:full.body.newest},token);
  assert.equal(next.body.conversations.length,0);
  await send({...student,action:'updateStudent',id:retry.body.conversation.id,student_essay:'다시 고친 글'});
  const changes=await send({action:'teacherList',after:full.body.newest},token);
  assert.equal(changes.body.conversations[0].student_essay,'다시 고친 글');
  deny();
  assert.equal((await send(essay)).status,429);
  assert.equal((await send(poll)).status,429);
});
