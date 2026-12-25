"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import Header from "@/components/Header";
import TeacherDashboard from "@/components/TeacherDashboard";
import { useFirebase, getTeacherToken, clearTeacherToken } from "@/hooks/useFirebase";

export default function TeacherPage() {
  const router = useRouter();
  const { conversations, updateConversation, deleteConversation, reload, loading, error, hasOlder, loadOlder } = useFirebase({ teacher: true });

  useEffect(() => {
    // 로그인 확인
    if (typeof window !== "undefined") {
      const userRole = sessionStorage.getItem("userRole");
      if (userRole !== "teacher" || !getTeacherToken()) {
        router.push("/login");
        return;
      }
    }
  }, [router]);

  const handleApprovalToggle = async (id: string, updates: any) => {
    await updateConversation(id, updates);
  };

  const handleDeleteConversation = async (id: string) => {
    await deleteConversation(id);
  };

  const handleLogout = () => {
    if (typeof window !== "undefined") {
      sessionStorage.removeItem("userRole");
      sessionStorage.removeItem("userName");
      clearTeacherToken();
      router.push("/login");
    }
  };

  return (
    <div className="min-h-full">
      <Header />
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <button onClick={reload} disabled={loading} className="bg-teal-800 text-white rounded-lg px-4 py-2">
            {loading?"확인 중…":"학생 활동 새로고침"}
          </button>
          {hasOlder && <button onClick={loadOlder} disabled={loading} className="text-teal-900 underline p-2">이전 기록 더 보기</button>}
          {error && <span role="alert" className="text-sm text-red-800">{error}</span>}
        </div>
        <TeacherDashboard
          conversations={conversations}
          onApprovalToggle={handleApprovalToggle}
          onDeleteConversation={handleDeleteConversation}
        />
      </main>
    </div>
  );
}

