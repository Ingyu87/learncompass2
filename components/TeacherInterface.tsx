"use client";

import { useState } from "react";
import TeacherLogin from "@/components/TeacherLogin";
import TeacherDashboard from "@/components/TeacherDashboard";
import KnowledgeManagement from "@/components/KnowledgeManagement";
import { useFirebase, clearTeacherToken, getTeacherToken } from "@/hooks/useFirebase";

export default function TeacherInterface() {
  const [isLoggedIn, setIsLoggedIn] = useState(() => !!getTeacherToken());
  const { conversations, updateConversation, deleteConversation, addConversation, selectLesson, reload, loading, error, lastUpdated, hasOlder, loadOlder } =
    useFirebase({teacher:true,enabled:isLoggedIn});

  const handleLogin = () => {
    setIsLoggedIn(true);
  };

  const handleLogout = () => {
    clearTeacherToken();
    setIsLoggedIn(false);
  };

  const handleApprovalToggle = async (id: string, updates: any) => {
    await updateConversation(id, updates);
  };

  const handleDeleteConversation = async (id: string) => {
    await deleteConversation(id);
  };

  if (!isLoggedIn) {
    return <TeacherLogin onLogin={handleLogin} />;
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-3">
        <button onClick={reload} disabled={loading} className="bg-teal-800 text-white rounded-lg px-4 py-2">
          {loading?"확인 중…":"학생 활동 새로고침"}
        </button>
        {hasOlder && <button onClick={loadOlder} disabled={loading} className="text-teal-900 underline p-2">이전 기록 더 보기</button>}
        {lastUpdated && <span className="text-sm text-gray-700">{lastUpdated} 확인</span>}
        {error && <span role="alert" className="text-sm text-red-800">{error}</span>}
      </div>
      <TeacherDashboard
        conversations={conversations}
        onApprovalToggle={handleApprovalToggle}
        onDeleteConversation={handleDeleteConversation}
        onLogout={handleLogout}
      />
      <KnowledgeManagement conversations={conversations} addConversation={addConversation} deleteConversation={deleteConversation} selectLesson={selectLesson}/>
    </div>
  );
}



