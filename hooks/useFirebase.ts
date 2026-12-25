"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import type { Timestamp } from "firebase/firestore";

export interface Conversation {
  id?: string;
  __backendId?: string;
  type?: string;
  student_name: string;
  grade: string;
  subject: string;
  learning_objective: string;
  question: string;
  ai_response: string;
  safety_status: string;
  timestamp: Date | Timestamp;
  teacher_approved: boolean;
  knowledge_title?: string;
  knowledge_content?: string;
  file_name?: string;
  content_type?: string;
  upload_date?: string | Date | Timestamp;
  selected?: boolean;
  area?: string;
  achievement_standard?: string;
  achievement_standard_text?: string;
  rubric?: {
    high: string;
    medium: string;
    low: string;
  };
  student_essay?: string;
  mindmap_data?: any;
  essay_submitted?: boolean;
  essay_timestamp?: Date | Timestamp;
  knowledge_reference_id?: string;
  violation_logs?: Array<{
    type: "copy_paste" | "profanity";
    timestamp: Date | Timestamp;
    detected_text?: string;
  }>;
}

const TOKEN_KEY = "teacherAccessToken";

export function getTeacherToken() {
  if (typeof window === "undefined") return "";
  return sessionStorage.getItem(TOKEN_KEY) || "";
}

export function setTeacherToken(token: string) {
  if (typeof window === "undefined") return;
  sessionStorage.setItem(TOKEN_KEY, token);
}

export function clearTeacherToken() {
  if (typeof window === "undefined") return;
  sessionStorage.removeItem(TOKEN_KEY);
}

async function api(body: Record<string, unknown>, withTeacher = false) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (withTeacher) {
    const token = getTeacherToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  if (["createStudent","getMine","updateStudent","checkAnswers"].includes(String(body.action))) {
    const key = "compass-check";
    const check = sessionStorage.getItem(key) || crypto.randomUUID();
    sessionStorage.setItem(key, check);
    body={...body, check};
  }
  const res = await fetch("/api/conversations", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "요청에 실패했습니다.");
  return data;
}

export async function teacherLogin(code: string) {
  const data = await api({ action: "teacherLogin", code });
  if (data.token) setTeacherToken(data.token);
  return data;
}

type Options = {
  studentName?: string;
  teacher?: boolean;
  enabled?: boolean;
};

export function endSession() {
  if (typeof window==="undefined") return;
  for (const key of Object.keys(sessionStorage)) {
    if (key.startsWith("compass-") || [TOKEN_KEY,"userNumber","userName","userRole"].includes(key)) {
      sessionStorage.removeItem(key);
    }
  }
}

type Changes = { conversations: Conversation[]; newest?: number; older?: string|null };

function mergeRows(initial: Conversation[], changes: Conversation[]) {
  const rows=new Map(initial.map(c=>[c.id,c]));
  changes.forEach(c=>rows.set(c.id,c));
  return Array.from(rows.values()).sort((a,b)=>String(b.timestamp||"").localeCompare(String(a.timestamp||"")));
}

export function useFirebase(opts: Options = {}) {
  const [conversations,setConversations]=useState<Conversation[]>([]);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  const [older,setOlder]=useState<string|null>(null);
  const [lastUpdated,setLastUpdated]=useState("");
  const studentName=opts.studentName||"";
  const teacher=!!opts.teacher;
  const enabled=opts.enabled!==false;
  const epoch=useRef(0);
  const latest=useRef(0);
  const pending=useRef<Conversation[]>([]);
  const next=useRef(0);
  const inFlight=useRef(false);
  const lastPoll=useRef(0);
  const revision=useRef(0);
  const edits=useRef(0);

  useEffect(()=>{
    pending.current=conversations.filter(c=>c.student_name===studentName && c.type==="conversation" && c.id && !c.teacher_approved);
  },[conversations,studentName]);

  const load=useCallback(async (mode:"initial"|"answers"|"poll"|"refresh"|"older"="refresh",cursor?:string)=>{
    if(!enabled || inFlight.current || edits.current)return;
    if(teacher && !getTeacherToken())return;
    const ticket=epoch.current;
    const version=revision.current;
    const valid=()=>ticket===epoch.current && version===revision.current;
    inFlight.current=true;
    setLoading(true);
    lastPoll.current=Date.now();
    try {
      if(teacher) {
        const incremental=mode==="poll" && !!latest.current;
        const result:Changes=await api({action:"teacherList",...(incremental?{after:latest.current}:{}),...(cursor?{older:cursor}:{})},true);
        if(!valid())return;
        if(!cursor && result.newest)latest.current=Math.max(latest.current,result.newest);
        if(!incremental || result.older)setOlder(result.older||null);
        setConversations(old=>mergeRows(incremental||cursor?old:[],result.conversations));
      } else {
        const reading=mode!=="answers";
        const history=studentName && (mode==="initial" || mode==="refresh");
        const waiting=pending.current;
        const start=next.current%Math.max(1,waiting.length);
        const ids=waiting.slice(start).concat(waiting.slice(0,start)).slice(0,12).map(c=>c.id);
        const [pub,mine]=await Promise.all([
          reading?api({action:"listPublic"}):null,
          history?api({action:"getMine",student_name:studentName}):
            (studentName && ids.length)?api({action:"checkAnswers",student_name:studentName,ids}):null
        ]);
        if(!valid())return;
        if(mine?.checked)next.current=start+ids.length;
        setConversations(old=>{
          const lessons=pub?pub.conversations:old.filter(c=>c.type==="knowledge");
          const previous=history?[]:old.filter(c=>c.type!=="knowledge" && !mine?.checked?.includes(c.id));
          return [...lessons,...mergeRows(previous,mine?.conversations||[])];
        });
      }
      if(valid()){
        setError("");
        setLastUpdated(new Date().toLocaleTimeString("ko-KR",{hour:"2-digit",minute:"2-digit",second:"2-digit"}));
      }
    } catch (e:any) {
      if(valid())setError(e?.message||"자료를 불러오지 못했어요. 잠시 후 다시 확인해 주세요.");
    } finally {
      if(ticket===epoch.current){inFlight.current=false;setLoading(false);}
    }
  },[enabled,studentName,teacher]);

  useEffect(()=>{
    ++epoch.current;
    inFlight.current=false;
    latest.current=0;
    pending.current=[];
    next.current=0;
    setOlder(null);
    setError("");
    setConversations(old=>teacher?[]:old.filter(c=>c.type==="knowledge" && c.selected));
    if(!enabled)return;
    void load("initial");
    const visible=()=>document.visibilityState==="visible" && navigator.onLine;
    const poll=()=>{if(visible())void load("poll")};
    const resume=()=>{if(Date.now()-lastPoll.current>=15000)poll()};
    const interval=setInterval(poll,teacher?120000:90000);
    const answers=studentName && !teacher?setInterval(()=>{
      if(visible() && pending.current.length && Date.now()-lastPoll.current>=12000)void load("answers");
    },20000):undefined;
    document.addEventListener("visibilitychange",resume);
    window.addEventListener("online",resume);
    return ()=>{
      ++epoch.current;
      clearInterval(interval);
      clearInterval(answers);
      document.removeEventListener("visibilitychange",resume);
      window.removeEventListener("online",resume);
    };
  },[enabled,load,teacher,studentName]);

  async function mutate(payload:Record<string,unknown>) {
    const ticket=epoch.current;
    edits.current++;
    revision.current++;
    try {
      const result=await api(payload,teacher);
      if(ticket!==epoch.current)return;
      if(result.conversation)setConversations(old=>mergeRows(old,[result.conversation]));
      if(payload.action==="teacherDelete")setConversations(old=>old.filter(c=>c.id!==payload.id));
      if(payload.action==="teacherSelect")setConversations(old=>old.map(c=>
        c.type==="knowledge" && (payload.selected || c.id===payload.id)?{...c,selected:c.id===payload.id && !!payload.selected}:c));
      return result.conversation as Conversation|undefined;
    } finally { edits.current--;revision.current++; }
  }

  const addConversation=(conversation:Omit<Conversation,"id">&{requestId?:string})=>
    mutate(teacher?{action:"teacherCreate",data:conversation}:{action:"createStudent",...conversation});
  const updateConversation=(id:string,updates:Partial<Conversation>)=>
    mutate(teacher?{action:"teacherUpdate",id,updates}:{action:"updateStudent",id,student_name:studentName,...updates});
  const deleteConversation=async(id:string)=>{await mutate({action:"teacherDelete",id})};
  const selectLesson=async(id:string,selected:boolean)=>{await mutate({action:"teacherSelect",id,selected})};
  return {
    conversations,loading,error,lastUpdated,addConversation,updateConversation,deleteConversation,selectLesson,
    reload:()=>load("refresh"),confirmAnswers:()=>load("answers"),hasOlder:!!older,
    loadOlder:()=>older?load("older",older):Promise.resolve(),
  };
}
