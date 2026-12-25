"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import Header from "@/components/Header";
import StudentInterface from "@/components/StudentInterface";

export default function StudentPage() {
  const router = useRouter();
  useEffect(() => {
    // 로그인 확인
    if (typeof window !== "undefined") {
      const userRole = sessionStorage.getItem("userRole");
      if (userRole !== "student") {
        router.push("/login");
        return;
      }
    }
  }, [router]);

  return (
    <div className="min-h-full">
      <Header />
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <StudentInterface />
      </main>
    </div>
  );
}

