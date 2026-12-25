"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import type { useFirebase } from "@/hooks/useFirebase";
import html2canvas from "html2canvas";

interface StudentEssayProps {
  studentNumber: string;
  grade: string;
  subject: string;
  learningObjective: string;
  conversations: any[];
  addConversation: ReturnType<typeof useFirebase>["addConversation"];
  updateConversation: ReturnType<typeof useFirebase>["updateConversation"];
  onSubmitting:(busy:boolean)=>void;
  selectedKnowledgeId?: string;
  selectedKnowledgeTitle?: string;
}

export default function StudentEssay({
  studentNumber,
  grade,
  subject,
  learningObjective,
  conversations,
  selectedKnowledgeId,
  selectedKnowledgeTitle, addConversation,updateConversation,onSubmitting,
}: StudentEssayProps) {
  const draftKey=studentNumber?"compass-essay:"+JSON.stringify([studentNumber,selectedKnowledgeId||selectedKnowledgeTitle]):"";
  const [draftStatus,setDraftStatus]=useState("");
  const submitting=useRef(false);
  const [essay, setEssay] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [mindmapData, setMindmapData] = useState<any>(null);
  const [violationLogs, setViolationLogs] = useState<Array<{ type: string; timestamp: Date; detected_text?: string }>>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mindmapRef = useRef<HTMLDivElement>(null);
  const lastPasteTime = useRef<number>(0);

  const matchesSelectedKnowledge = useCallback(
    (c: any) => {
      if (!selectedKnowledgeId && !selectedKnowledgeTitle) {
        return true;
      }

      if (selectedKnowledgeId) {
        if (c.knowledge_reference_id === selectedKnowledgeId) {
          return true;
        }
        if (!c.knowledge_reference_id && selectedKnowledgeTitle && c.knowledge_title === selectedKnowledgeTitle) {
          return true;
        }
        return false;
      }

      if (selectedKnowledgeTitle) {
        return c.knowledge_title === selectedKnowledgeTitle;
      }

      return false;
    },
    [selectedKnowledgeId, selectedKnowledgeTitle]
  );

  const dirty=useRef(false);
  const activeDraft=useRef("");
  // 기존 제출한 글 확인 (지식별로 구분)
  useEffect(() => {
    const identity=JSON.stringify([studentNumber,selectedKnowledgeId,selectedKnowledgeTitle]);
    if (identity !== activeDraft.current) {
      activeDraft.current=identity;
      dirty.current=false;
      if(draftKey){
        const saved=sessionStorage.getItem(draftKey);
        if(saved!==null){
          setEssay(saved);
          dirty.current=true;
          setDraftStatus("이 탭에 남겨 둔 글을 불러왔어요.");
        }
      }
    }
    if (dirty.current) return;
    if (!studentNumber) {
      setEssay("");
      setMindmapData(null);
      setViolationLogs([]);
      return;
    }

    const existingEssay = conversations.find(
      (c: any) =>
        c.type === "essay" &&
        c.student_name === studentNumber &&
        c.essay_submitted === true &&
        matchesSelectedKnowledge(c)
    );

    if (existingEssay) {
      setEssay(existingEssay.student_essay || "");
      setDraftStatus("제출한 글을 고쳐서 다시 낼 수 있어요.");
      setMindmapData(existingEssay.mindmap_data || null);
      setViolationLogs(existingEssay.violation_logs || []);
    } else {
      setEssay("");
      setMindmapData(null);
      setViolationLogs([]);
    }
  }, [conversations, studentNumber, matchesSelectedKnowledge]);

  // 복사/붙여넣기 차단
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const handlePaste = (e: ClipboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const now = Date.now();
      if (now - lastPasteTime.current > 1000) {
        lastPasteTime.current = now;
        const newLog = {
          type: "copy_paste",
          timestamp: new Date(),
          detected_text: "붙여넣기 시도 감지",
        };
        setViolationLogs((prev) => [...prev, newLog]);
        alert("복사한 내용을 붙여넣을 수 없습니다. 직접 작성해주세요.");
      }
      return false;
    };

    const handleCopy = (e: ClipboardEvent) => {
      if (textarea === document.activeElement) {
        e.preventDefault();
        e.stopPropagation();
        alert("복사할 수 없습니다.");
        return false;
      }
    };

    const handleCut = (e: ClipboardEvent) => {
      if (textarea === document.activeElement) {
        e.preventDefault();
        e.stopPropagation();
        alert("잘라내기를 할 수 없습니다.");
        return false;
      }
    };

    // 키보드 단축키 차단 (Ctrl+V, Ctrl+C, Ctrl+X, Shift+Insert)
    const handleKeyDown = (e: KeyboardEvent) => {
      const isPaste = (e.ctrlKey || e.metaKey) && (e.key === "v" || e.key === "V");
      const isCopy = (e.ctrlKey || e.metaKey) && (e.key === "c" || e.key === "C");
      const isCut = (e.ctrlKey || e.metaKey) && (e.key === "x" || e.key === "X");
      const isShiftInsert = e.shiftKey && e.key === "Insert";

      if (isPaste || isShiftInsert) {
        e.preventDefault();
        e.stopPropagation();
        const now = Date.now();
        if (now - lastPasteTime.current > 1000) {
          lastPasteTime.current = now;
          const newLog = {
            type: "copy_paste",
            timestamp: new Date(),
            detected_text: "붙여넣기 시도 감지 (키보드)",
          };
          setViolationLogs((prev) => [...prev, newLog]);
          alert("복사한 내용을 붙여넣을 수 없습니다. 직접 작성해주세요.");
        }
        return false;
      }

      if (isCopy || isCut) {
        if (textarea === document.activeElement) {
          e.preventDefault();
          e.stopPropagation();
          alert(isCopy ? "복사할 수 없습니다." : "잘라내기를 할 수 없습니다.");
          return false;
        }
      }
    };

    // 우클릭 메뉴 차단
    const handleContextMenu = (e: MouseEvent) => {
      if (textarea === e.target || textarea.contains(e.target as Node)) {
        e.preventDefault();
        return false;
      }
    };

    // 이벤트 리스너 등록
    textarea.addEventListener("paste", handlePaste, true);
    textarea.addEventListener("copy", handleCopy, true);
    textarea.addEventListener("cut", handleCut, true);
    textarea.addEventListener("keydown", handleKeyDown, true);
    textarea.addEventListener("contextmenu", handleContextMenu, true);

    // 전역 이벤트도 차단 (더 강력한 방지)
    const handleGlobalPaste = (e: ClipboardEvent) => {
      if (textarea === document.activeElement) {
        e.preventDefault();
        e.stopPropagation();
        return false;
      }
    };

    document.addEventListener("paste", handleGlobalPaste, true);

    return () => {
      textarea.removeEventListener("paste", handlePaste, true);
      textarea.removeEventListener("copy", handleCopy, true);
      textarea.removeEventListener("cut", handleCut, true);
      textarea.removeEventListener("keydown", handleKeyDown, true);
      textarea.removeEventListener("contextmenu", handleContextMenu, true);
      document.removeEventListener("paste", handleGlobalPaste, true);
    };
  }, [essay]);

  // 비속어 감지
  const checkProfanity = (text: string): boolean => {
    const profanityKeywords = [
      "바보",
      "멍청이",
      "미친",
      "죽어",
      "꺼져",
      "시발",
      "개새끼",
      "병신",
      "욕설",
    ];
    const textLower = text.toLowerCase();
    for (const keyword of profanityKeywords) {
      if (textLower.includes(keyword)) {
        const newLog = {
          type: "profanity",
          timestamp: new Date(),
          detected_text: keyword,
        };
        setViolationLogs((prev) => [...prev, newLog]);
        return true;
      }
    }
    return false;
  };

  const handleEssayChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const newText = e.target.value;
    dirty.current=true;
    setEssay(newText);
    if (draftKey) {
      try {
        sessionStorage.setItem(draftKey,newText);
        setDraftStatus("작성 중인 글은 이 탭에 보관해요.");
      } catch {
        setDraftStatus("임시로 저장할 수 없어요. ‘내 글 저장’으로 파일을 받아 주세요.");
      }
    }
    
    // 비속어 감지
    if (checkProfanity(newText)) {
      alert("바른 말을 사용해주세요.");
    }
  };

  const handleDownloadMindmap = async () => {
    if (!mindmapRef.current || !mindmapData) {
      alert("마인드맵을 다운로드할 수 없습니다.");
      return;
    }

    try {
      // html2canvas로 마인드맵 캡처
      const canvas = await html2canvas(mindmapRef.current, {
        backgroundColor: "#f9fafb", // bg-gray-50 색상
        scale: 2, // 고해상도
        logging: false,
      });

      // Canvas를 PNG로 변환
      const dataUrl = canvas.toDataURL("image/png");
      
      // 다운로드 링크 생성
      const link = document.createElement("a");
      const fileName = `마인드맵_${studentNumber}_${new Date().toISOString().split("T")[0]}.png`;
      link.download = fileName;
      link.href = dataUrl;
      
      // 다운로드 실행
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      
      alert("마인드맵이 다운로드되었습니다!");
    } catch (error) {
      console.error("마인드맵 다운로드 오류:", error);
      alert("마인드맵 다운로드에 실패했습니다. 다시 시도해주세요.");
    }
  };

  const handleSubmit = async (useAI=true) => {
    if(submitting.current)return;
    if (!essay.trim()) {
      alert("글을 작성해주세요.");
      return;
    }

    if (essay.trim().length < 50) {
      alert("최소 50자 이상 작성해주세요.");
      return;
    }

    if(useAI && !confirm("정리한 글과 학습 목표를 OpenAI에 보내 마인드맵을 만들까요? 이름과 연락처는 먼저 지워 주세요."))return;
    submitting.current=true;
    onSubmitting(true);
    setIsSubmitting(true);

    try {
      // AI 마인드맵 생성
      let data:{mindmap:any}={mindmap:null};
      if(useAI)try{
      const response = await fetch("/api/generate-mindmap", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          essay: essay,
          grade: grade,
          subject: subject,
          learningObjective: learningObjective,
        }),
      });

      if (!response.ok) {
        throw new Error("마인드맵 생성에 실패했습니다.");
      }

      data=await response.json();
      }catch {
        if(!confirm("마인드맵을 만들지 못했어요. 쓴 글만 선생님께 제출할까요?"))return;
      }
      setMindmapData(data.mindmap);

      // Firebase에 저장
      const existingEssay = conversations.find(
        (c: any) =>
          c.type === "essay" &&
          c.student_name === studentNumber &&
          c.essay_submitted === true &&
          matchesSelectedKnowledge(c)
      );

      const essayData = {
        type: "essay",
        student_name: studentNumber,
        grade: grade,
        subject: subject,
        learning_objective: learningObjective,
        student_essay: essay,
        mindmap_data: data.mindmap,
        essay_submitted: true,
        essay_timestamp: new Date().toISOString(),
        violation_logs: violationLogs,
        timestamp: new Date().toISOString(),
        teacher_approved: false,
        question: "",
        ai_response: "",
        safety_status: "안전",
        knowledge_reference_id: selectedKnowledgeId || "",
        knowledge_title: selectedKnowledgeTitle || "",
      };

      if (existingEssay && existingEssay.id) {
        await updateConversation(existingEssay.id, essayData as any);
      } else {
        await addConversation(essayData as any);
      }

      dirty.current=false;
      if(draftKey)sessionStorage.removeItem(draftKey);
      setDraftStatus("제출했어요. 글을 고쳐서 다시 낼 수 있어요.");
      alert("글을 제출했어요. 선생님이 확인하실 수 있어요.");
    } catch (error: any) {
      console.error("제출 오류:", error);
      alert(`제출에 실패했습니다: ${error.message}`);
    } finally {
      submitting.current=false;
      onSubmitting(false);
      setIsSubmitting(false);
    }
  };

  if (!studentNumber) {
    return (
      <div className="bg-white rounded-xl card-shadow p-4 sm:p-6">
        <h2 className="text-lg sm:text-xl font-bold text-gray-800 mb-3 sm:mb-4 flex items-center">
          <span className="mr-2">✍️</span> 배운 내용 정리하기
        </h2>
        <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3 sm:p-4">
          <p className="text-xs sm:text-sm text-yellow-800">
            학생 번호를 먼저 입력해주세요.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-xl card-shadow p-4 sm:p-6">
      <h2 className="text-lg sm:text-xl font-bold text-gray-800 mb-3 sm:mb-4 flex items-center">
        <span className="mr-2">✍️</span> 배운 내용 정리하기
      </h2>
      
      <div className="space-y-3 sm:space-y-4">
        <div>
          <button type="button" className="float-right py-2 px-3 rounded-lg bg-teal-50 text-teal-800 font-semibold" onClick={()=>{
            const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([essay],{type:"text/plain;charset=utf-8"}));a.download="배운 내용.txt";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
          }}>내 글 저장</button>
          <label className="block text-xs sm:text-sm font-medium text-gray-700 mb-2">
            챗봇과의 대화를 바탕으로 배운 내용을 글로 작성해주세요
          </label>
          <textarea
            ref={textareaRef}
            rows={8}
            maxLength={20000}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 text-sm sm:text-base"
            placeholder="챗봇과의 대화를 바탕으로 배운 내용을 직접 작성해주세요. (최소 50자 이상)"
            value={essay}
            onChange={handleEssayChange}
            disabled={isSubmitting}
            onPaste={(e) => {
              e.preventDefault();
              const now = Date.now();
              if (now - lastPasteTime.current > 1000) {
                lastPasteTime.current = now;
                const newLog = {
                  type: "copy_paste",
                  timestamp: new Date(),
                  detected_text: "붙여넣기 시도 감지 (React)",
                };
                setViolationLogs((prev) => [...prev, newLog]);
                alert("복사한 내용을 붙여넣을 수 없습니다. 직접 작성해주세요.");
              }
            }}
            onCopy={(e) => {
              e.preventDefault();
              alert("복사할 수 없습니다.");
            }}
            onCut={(e) => {
              e.preventDefault();
              alert("잘라내기를 할 수 없습니다.");
            }}
            onContextMenu={(e) => {
              e.preventDefault();
            }}
          />
          <div className="mt-2 flex items-center justify-between">
            <p className="text-[10px] sm:text-xs text-gray-500">
              {essay.length}자 / 최소 50자
            </p>
            {violationLogs.length > 0 && (
              <p className="text-[10px] sm:text-xs text-red-500">
                ⚠️ 부적절한 행위: {violationLogs.length}회
              </p>
            )}
          </div>
        </div>

        {draftStatus && <p className="text-sm text-teal-900" role="status">{draftStatus}</p>}
        <button onClick={()=>handleSubmit(false)} disabled={isSubmitting || essay.trim().length < 50} className="w-full bg-teal-800 text-white p-3 rounded-lg mb-2 disabled:bg-gray-300">글만 제출하기</button>
        <button
          onClick={()=>handleSubmit(true)}
          disabled={isSubmitting || essay.trim().length < 50}
          className="w-full px-4 py-2 sm:py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-gray-300 disabled:cursor-not-allowed text-sm sm:text-base"
        >
          {isSubmitting ? "제출 중..." : "AI 마인드맵과 함께 제출하기"}
        </button>

        {mindmapData && (
          <div className="mt-4 sm:mt-6">
            <div className="flex items-center justify-between mb-2 sm:mb-3">
              <h3 className="text-base sm:text-lg font-bold text-gray-800">마인드맵</h3>
              <button
                onClick={handleDownloadMindmap}
                className="px-3 py-1.5 sm:px-4 sm:py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 text-xs sm:text-sm flex items-center space-x-1 sm:space-x-2"
              >
                <span>📥</span>
                <span>다운로드</span>
              </button>
            </div>
            <div 
              ref={mindmapRef}
              className="border border-gray-200 rounded-lg p-2 sm:p-4 bg-gray-50 overflow-x-auto"
            >
              <MindmapVisualization data={mindmapData} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// 마인드맵 시각화 컴포넌트
function MindmapVisualization({ data }: { data: any }) {
  if (!data || !data.root) {
    return <p className="text-gray-500">마인드맵 데이터가 없습니다.</p>;
  }

  return (
    <div className="mindmap-container">
      <div className="mindmap-root">
        <div className="mindmap-node root-node">
          <div className="font-bold text-lg">{data.root.name || "주제"}</div>
        </div>
        {data.root.children && data.root.children.length > 0 && (
          <div className="mindmap-branches">
            {data.root.children.map((child: any, idx: number) => (
              <div key={idx} className="mindmap-branch">
                <div className="mindmap-node branch-node">
                  <div className="font-semibold">{child.name}</div>
                  {child.children && child.children.length > 0 && (
                    <div className="mindmap-sub-branches">
                      {child.children.map((subChild: any, subIdx: number) => (
                        <div key={subIdx} className="mindmap-sub-node">
                          {subChild.name}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <style jsx>{`
        .mindmap-container {
          width: 100%;
          overflow-x: auto;
          padding: 20px;
        }
        .mindmap-root {
          display: flex;
          flex-direction: column;
          align-items: center;
        }
        .mindmap-node {
          padding: 12px 20px;
          border-radius: 8px;
          margin: 8px;
          box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
        }
        .root-node {
          background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
          color: white;
          font-size: 18px;
          margin-bottom: 20px;
        }
        .mindmap-branches {
          display: flex;
          flex-wrap: wrap;
          justify-content: center;
          gap: 20px;
        }
        .mindmap-branch {
          flex: 1;
          min-width: 200px;
          max-width: 300px;
        }
        .branch-node {
          background: linear-gradient(135deg, #f093fb 0%, #f5576c 100%);
          color: white;
        }
        .mindmap-sub-branches {
          margin-top: 10px;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .mindmap-sub-node {
          padding: 8px 12px;
          background: #e0e7ff;
          border-radius: 6px;
          font-size: 14px;
          color: #4b5563;
        }
      `}</style>
    </div>
  );
}

