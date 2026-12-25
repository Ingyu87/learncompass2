import {debitDB} from '@/lib/db-budget'
import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import admin from "firebase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_FAILS = 5;
const LOCK_MS = 5 * 60 * 1000;
const SESSION_MS = 12 * 60 * 60 * 1000;

class HttpError extends Error {
  status: number;
  constructor(status: number, msg: string) {
    super(msg);
    this.status = status;
  }
}

function getAdmin() {
  if (!admin.apps.length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON || "";
    if (!raw) throw new HttpError(500, "서버 설정이 없습니다.");
    const sa = JSON.parse(raw);
    admin.initializeApp({ credential: admin.credential.cert(sa) });
  }
  return admin;
}

function teacherSecret() {
  const code = process.env.TEACHER_ACCESS_CODE || "";
  if (!code) throw new HttpError(500, "교사 인증 코드가 설정되지 않았습니다.");
  return code;
}

function signTeacherToken() {
  const payload = Buffer.from(JSON.stringify({ role: "teacher", exp: Date.now() + SESSION_MS })).toString("base64url");
  const sig = crypto.createHmac("sha256", teacherSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function verifyTeacherToken(req: NextRequest) {
  const header = req.headers.get("authorization") || "";
  const m = /^Bearer (.+)$/.exec(header);
  const token = m?.[1] || "";
  const [payload, sig] = token.split(".");
  if (!payload || !sig) throw new HttpError(401, "교사 로그인이 필요합니다.");
  const expected = crypto.createHmac("sha256", teacherSecret()).update(payload).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new HttpError(401, "교사 로그인이 필요합니다.");
  let data: { role?: string; exp?: number };
  try {
    data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    throw new HttpError(401, "교사 로그인이 필요합니다.");
  }
  if (data.role !== "teacher" || !data.exp || data.exp < Date.now()) {
    throw new HttpError(401, "로그인이 만료되었습니다. 다시 로그인해주세요.");
  }
}

function clip(s: unknown, max: number) {
  return String(s ?? "").trim().slice(0, max);
}

function serialize(id: string, data: FirebaseFirestore.DocumentData) {
  const out: Record<string, unknown> = { id, ...data };
  delete out.tab_digest;
  for (const key of Object.keys(out)) {
    const v = out[key];
    if (v && typeof v === "object" && typeof (v as { toDate?: () => Date }).toDate === "function") {
      out[key] = (v as { toDate: () => Date }).toDate().toISOString();
    }
  }
  return out;
}

const STUDENT_CREATE_BLOCK = new Set([
  "teacher_approved",
  "ai_response",
  "selected",
]);

async function checkTeacherLock(db: FirebaseFirestore.Firestore) {
  const lockRef = db.collection("_locks").doc("teacher-login");
  const lock = await lockRef.get();
  const now = Date.now();
  const lockedUntil = lock.exists ? Number(lock.get("lockedUntil") || 0) : 0;
  if (lockedUntil > now) {
    throw new HttpError(429, `비밀번호를 여러 번 틀렸어요. ${Math.ceil((lockedUntil - now) / 60000)}분 뒤에 다시 해 보세요.`);
  }
  return { lockRef, lock, now, lockedUntil };
}

function checkDigest(body: any, num: string) {
  const check=String(body.check||"");
  if(!/^[0-9a-f-]{36}$/i.test(check) || !/^[1-9]\d{0,2}$/.test(num)) {
    throw new HttpError(400,"학생 번호를 다시 확인해 주세요.");
  }
  return crypto.createHash("sha256").update(check+"|"+num).digest("hex");
}


async function allowance(db:FirebaseFirestore.Firestore,r:number,w=0,d=0){
 if(!await debitDB(db,'learn',r,w,d))throw new HttpError(429,'지금은 자료를 더 불러오거나 저장할 수 없어요. 작성한 글을 기기에 보관해 주세요.')
}
async function pages(db:FirebaseFirestore.Firestore,q:FirebaseFirestore.Query,maximum:number,step:number){
 const docs:FirebaseFirestore.QueryDocumentSnapshot[]=[]
 while(docs.length<maximum){
  const n=Math.min(maximum-docs.length,step)
  await allowance(db,n)
  const page=await q.limit(n).get()
  docs.push(...page.docs)
  if(page.size<n)break
  q=q.startAfter(page.docs[page.size-1])
 }
 return {docs}
}
// Share only the currently selected lesson across simultaneous classroom requests.
let shared: {until:number; value:Promise<{conversations:unknown[]}>} | undefined;
const actions: Record<string, (db: FirebaseFirestore.Firestore, body: any, req: NextRequest) => Promise<unknown>> = {
  async listPublic(db) {
    if (shared && shared.until>Date.now()) return shared.value;
    const value=(async()=>{
      await allowance(db,2);
      const snap=await db.collection("conversations").where("selected","==",true).limit(2).get();
      return {conversations:snap.docs.filter(d=>d.get("type")==="knowledge").map(d=>serialize(d.id,d.data()))};
    })();
    shared={until:Date.now()+25000,value};
    try {return await value;}
    catch(error){if(shared?.value===value)shared=undefined;throw error;}
  },

  async checkAnswers(db,body) {
    const digest=checkDigest(body,clip(body.student_name,3));
    const ids=Array.from(new Set<string>(Array.isArray(body.ids)?body.ids:[]));
    if (!ids.length || ids.length>12 || ids.some(id=>typeof id!=="string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(id))) {
      throw new HttpError(400,"질문을 다시 확인해 주세요.");
    }
    await allowance(db,ids.length);
    const docs=await db.getAll(...ids.map(id=>db.collection("conversations").doc(id)));
    const conversations=docs.filter(d=>d.exists && d.get("tab_digest")===digest && d.get("type")==="conversation")
      .map(d=>serialize(d.id,d.data()||{}));
    return {conversations,checked:ids};
  },

  async getMine(db, body) {
    const studentName = clip(body.student_name ?? body.studentName, 50);
    if (!studentName) throw new HttpError(400, "학생 번호를 입력해주세요.");
    const digest=checkDigest(body,studentName);
    const snap = await pages(db,db.collection("conversations").where("tab_digest", "==", digest),200,12);
    const conversations = snap.docs
      .map((d) => serialize(d.id, d.data()))
      .filter((c) => c.type !== "knowledge");
    return { conversations };
  },

  async createStudent(db, body) {
    const type = body.type === "essay" ? "essay" : "conversation";
    const student_name = clip(body.student_name, 50);
    if (!student_name) throw new HttpError(400, "학생 번호를 입력해주세요.");
    const doc: Record<string, unknown> = {
      type,
      student_name,
      tab_digest:checkDigest(body,student_name),
      grade: clip(body.grade, 40),
      subject: clip(body.subject, 40),
      learning_objective: clip(body.learning_objective, 500),
      question: clip(body.question, 4000),
      ai_response: "",
      safety_status: clip(body.safety_status, 40) || "안전",
      timestamp: admin.firestore.FieldValue.serverTimestamp(),
      teacher_approved: false,
      knowledge_title: clip(body.knowledge_title, 200),
      knowledge_reference_id: clip(body.knowledge_reference_id, 80),
      student_essay: clip(body.student_essay, 20000),
      mindmap_data: body.mindmap_data ?? null,
      essay_submitted: type === "essay" ? !!body.essay_submitted : false,
      essay_timestamp: body.essay_timestamp || null,
      violation_logs: Array.isArray(body.violation_logs) ? body.violation_logs.slice(0, 50) : [],
    };
    if (type === "essay" && !doc.student_essay) throw new HttpError(400, "글을 입력해주세요.");
    if (type === "conversation" && String(doc.question).length < 3) throw new HttpError(400, "질문을 입력해주세요.");
    const requestId=clip(body.requestId,40);
    const lesson=doc.knowledge_reference_id || doc.knowledge_title;
    const unique=type==="essay" && lesson
      ? [doc.tab_digest,type,lesson]
      : /^[a-f0-9-]{36}$/i.test(requestId) ? [doc.tab_digest,type,requestId] : null;
    const collection=db.collection("conversations");
    const ref=unique?collection.doc(crypto.createHash("sha256").update(JSON.stringify(unique)).digest("hex")):collection.doc();
    await allowance(db,1,1);
    if (type==="essay") {
      await ref.set(doc);
    } else {
      // A retry after an interrupted response must not overwrite a teacher's answer.
      try { await ref.create(doc); }
      catch (e:any) { if (e.code!==6 && e.code!=="already-exists") throw e; }
    }
    const saved = await ref.get();
    return { ok: true, conversation: serialize(ref.id, saved.data() || doc) };
  },

  async updateStudent(db, body) {
    const id = clip(body.id, 80);
    const student_name = clip(body.student_name, 50);
    if (!id || id.includes("/") || !student_name) throw new HttpError(400, "학생 정보와 문서가 필요합니다.");
    await allowance(db,2,1);
    const ref = db.collection("conversations").doc(id);
    const snap = await ref.get();
    if (!snap.exists) throw new HttpError(404, "문서를 찾을 수 없습니다.");
    if (String(snap.get("student_name") || "") !== student_name || snap.get("tab_digest")!==checkDigest(body,student_name)) {
      throw new HttpError(403, "내 글만 수정할 수 있습니다.");
    }
    const allowed: Record<string, unknown> = {};
    if ("student_essay" in body) allowed.student_essay = clip(body.student_essay, 20000);
    if ("mindmap_data" in body) allowed.mindmap_data = body.mindmap_data ?? null;
    if ("essay_submitted" in body) allowed.essay_submitted = !!body.essay_submitted;
    if ("essay_timestamp" in body) allowed.essay_timestamp = body.essay_timestamp || null;
    if ("violation_logs" in body && Array.isArray(body.violation_logs)) {
      allowed.violation_logs = body.violation_logs.slice(0, 50);
    }
    if ("question" in body && snap.get("type") !== "essay") allowed.question = clip(body.question, 4000);
    if (Object.keys(allowed).length === 0) throw new HttpError(400, "수정할 내용이 없습니다.");
    if (snap.get("type")==="essay") allowed.timestamp=admin.firestore.FieldValue.serverTimestamp();
    await ref.update(allowed);
    const saved = await ref.get();
    return { ok: true, conversation: serialize(id, saved.data() || {}) };
  },

  async teacherLogin(db, body) {
    const code = String(body.code || body.password || "");
    await allowance(db,1,1,1);
    const { lockRef, lock, now, lockedUntil } = await checkTeacherLock(db);
    const expected = teacherSecret();
    const a = Buffer.from(code);
    const b = Buffer.from(expected);
    const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
    if (!ok) {
      const fails = (lock.exists && lockedUntil <= now && lockedUntil !== 0 ? 0 : (lock.exists ? Number(lock.get("fails") || 0) : 0)) + 1;
      await lockRef.set(fails >= MAX_FAILS ? { fails: 0, lockedUntil: now + LOCK_MS } : { fails, lockedUntil: 0 });
      if (fails >= MAX_FAILS) throw new HttpError(429, "비밀번호를 5번 틀려서 5분 동안 잠겼어요.");
      throw new HttpError(401, `비밀번호가 올바르지 않습니다. (${fails}/${MAX_FAILS})`);
    }
    if (lock.exists) await lockRef.delete();
    return { ok: true, token: signTeacherToken() };
  },

  async teacherList(db, body, req) {
    verifyTeacherToken(req);
    const table=db.collection("conversations");
    // Initial load includes all lesson references. Interval refreshes fetch only newly written work.
    let q: FirebaseFirestore.Query=table.orderBy("timestamp","desc");
    const after=Number(body.after);
    const more=clip(body.older,80);
    if (more) {
      if (more.includes("/")) throw new HttpError(400,"이전 기록을 다시 선택해 주세요.");
      await allowance(db,1);
      const cursor=await table.doc(more).get();
      if (!cursor.exists) throw new HttpError(409,"목록을 새로고침한 뒤 다시 선택해 주세요.");
      q=q.startAfter(cursor);
    } else if(Number.isFinite(after) && after>0) {
      q=q.where("timestamp",">",new Date(after));
    }
    const incremental=!more && Number.isFinite(after) && after>0;
    const max=incremental?100:120;
    const {docs}=await pages(db,q,max,incremental?8:30);
    const rows=new Map(docs.map(d=>[d.id,serialize(d.id,d.data())]));
    if (!incremental && !more) {
      const lessons=await pages(db,table.where("type","==","knowledge"),999,12);
      for(const d of lessons.docs) rows.set(d.id,serialize(d.id,d.data()));
    }
    const conversations=Array.from(rows.values());
    conversations.sort((a,b)=>String(b.timestamp||"").localeCompare(String(a.timestamp||"")));
    const newest=docs[0]?.get("timestamp")?.toMillis?.();
    return { conversations, newest, older:docs.length===max?docs[docs.length-1].id:null };
  },

  async teacherSelect(db,body,req) {
    verifyTeacherToken(req);
    const id=clip(body.id,80);
    if(!id || id.includes("/") || typeof body.selected!=="boolean") throw new HttpError(400,"자료를 다시 선택해 주세요.");
    const table=db.collection("conversations");
    const guard=db.collection("_locks").doc("current-lesson");
    for (let attempt=0;attempt<2;attempt++) {
      await allowance(db,10,9);
      try {
        await db.runTransaction(async tx=>{
          await tx.get(guard);
          const target=await tx.get(table.doc(id));
          if(target.get("type")!=="knowledge")throw new HttpError(404,"자료를 찾지 못했습니다. 목록을 새로고침해 주세요.");
          const previous=await tx.get(table.where("selected","==",true).limit(8));
          if(previous.size>=8)throw new HttpError(409,"선택된 자료를 확인해 주세요.");
          if(body.selected)for(const row of previous.docs)if(row.id!==id)tx.update(row.ref,{selected:false});
          tx.update(target.ref,{selected:body.selected});
          tx.set(guard,{changedAt:admin.firestore.FieldValue.serverTimestamp()});
        },{maxAttempts:1});
        shared=undefined;
        return {ok:true};
      } catch(error:any) {
        if(attempt || error.code!==10)throw error;
      }
    }
  },

  async teacherUpdate(db, body, req) {
    verifyTeacherToken(req);
    const id = clip(body.id, 80);
    if (!id || id.includes("/")) throw new HttpError(400, "문서 ID가 필요합니다.");
    const updates = { ...(body.updates || body) };
    delete updates.id;
    delete updates.action;
    delete updates.updates;
    if (!Object.keys(updates).length) throw new HttpError(400, "수정할 내용이 없습니다.");
    await allowance(db,1,1);
    await db.collection("conversations").doc(id).update(updates);
    if("selected" in updates || "knowledge_content" in updates) shared=undefined;
    const saved = await db.collection("conversations").doc(id).get();
    return { ok: true, conversation: serialize(id, saved.data() || {}) };
  },

  async teacherCreate(db, body, req) {
    verifyTeacherToken(req);
    const data = { ...(body.data || body) };
    delete data.action;
    delete data.data;
    data.type = data.type || "knowledge";
    data.timestamp = admin.firestore.FieldValue.serverTimestamp();
    if (data.type !== "knowledge" && STUDENT_CREATE_BLOCK.has("x")) {
      // placeholder to keep set referenced
    }
    await allowance(db,1,1);
    const ref = await db.collection("conversations").add(data);
    if(data.selected)shared=undefined;
    const saved = await ref.get();
    return { ok: true, conversation: serialize(ref.id, saved.data() || data) };
  },

  async teacherDelete(db, body, req) {
    verifyTeacherToken(req);
    const id = clip(body.id, 80);
    if (!id || id.includes("/")) throw new HttpError(400, "문서 ID가 필요합니다.");
    await allowance(db,0,0,1);
    await db.collection("conversations").doc(id).delete();
    shared=undefined;
    return { ok: true };
  },
};

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    if (!body || typeof body.action!=='string' || !Object.prototype.hasOwnProperty.call(actions,body.action)||Buffer.byteLength(JSON.stringify(body))>140000)throw new HttpError(400,"요청 내용을 확인하세요.");
    const fn = actions[body.action];
    if (!fn) throw new HttpError(400, "알 수 없는 요청입니다.");
    const db = getAdmin().firestore();
    const result = await fn(db, body, request);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (e: any) {
    if (!(e instanceof HttpError)) console.error("conversations api error:", e);
    const status = e instanceof HttpError ? e.status : 500;
    return NextResponse.json(
      { error: e instanceof HttpError ? e.message : "서버 오류가 발생했습니다." },
      { status, headers: { "Cache-Control": "no-store" } }
    );
  }
}
