"use client";

import { useState, useEffect } from "react";
import ChatInterface from "@/components/ChatInterface";
import StudentEssay from "@/components/StudentEssay";
import { endSession, useFirebase } from "@/hooks/useFirebase";

export default function StudentInterface() {
  const [learningConfig, setLearningConfig] = useState({
    studentNumber: "",
    grade: "",
    subject: "",
    learningObjective: "",
  });
  const [number,setNumber]=useState("");
  const [resuming,setResuming]=useState(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const { conversations,addConversation,updateConversation,confirmAnswers,reload,error,loading } =
    useFirebase({studentName:learningConfig.studentNumber});
  useEffect(()=>{
    setResuming(!!sessionStorage.getItem("compass-check"));
  },[]);
  function finish() {
    if(!confirm("이 탭의 임시 글과 학생 번호를 지우고 끝낼까요? 이미 제출한 글은 선생님이 볼 수 있어요."))return;
    endSession();
    location.reload();
  }
  function join() {
    if(!/^[1-9]\d{0,2}$/.test(number))return;
    const previous=sessionStorage.getItem("compass-number");
    if(previous && previous!==number){
      setNotice("이전 활동과 학생 번호가 달라요. 새로 시작하려면 ‘이전 활동 지우기’를 눌러 주세요.");
      return;
    }
    sessionStorage.setItem("compass-number",number);
    setResuming(false);
    setNotice("");
    setLearningConfig(old=>({...old,studentNumber:number}));
  }

  // 교사가 선택한 지식 찾기
  const knowledgeData = conversations.filter((item: any) => item.type === "knowledge");
  const latest = knowledgeData.find((k: any) => k.selected === true);
  const [heldLesson,holdLesson]=useState<typeof latest>();
  const selectedKnowledge=learningConfig.studentNumber?heldLesson||latest:latest;
  const hasNewLesson=!!(latest&&selectedKnowledge&&latest.id!==selectedKnowledge.id);
  useEffect(()=>{
    if(!learningConfig.studentNumber || !heldLesson)holdLesson(latest);
  },[learningConfig.studentNumber,latest,heldLesson]);

  // 선택된 지식이 있으면 자동으로 설정
  useEffect(() => {
    if (selectedKnowledge) {
      setLearningConfig({
        studentNumber: learningConfig.studentNumber,
        grade: selectedKnowledge.grade || "",
        subject: selectedKnowledge.subject || "",
        learningObjective: selectedKnowledge.achievement_standard_text || selectedKnowledge.learning_objective || "",
      });
    }
  }, [selectedKnowledge]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-8">
      <div className="lg:col-span-1 order-1 lg:order-1">
        {/* 학습 정보 표시 */}
        <div className="bg-white rounded-xl card-shadow p-4 sm:p-6 mb-4 sm:mb-6">
          <h2 className="lesson-title text-lg sm:text-xl font-bold mb-3 sm:mb-4 flex items-center">
            <span className="brass-compass" aria-hidden="true" />학습 정보
            {(learningConfig.studentNumber||resuming) &&
              <button disabled={busy} className="ml-auto text-xs text-teal-800 underline" onClick={finish}>
                {learningConfig.studentNumber?"활동 끝내기":"이전 활동 지우기"}
              </button>}
          </h2>
          
          {error && <p role="alert" className="mb-2 text-red-800 text-sm">{error}</p>}
          <div className="flex flex-wrap items-center justify-between gap-1 mb-3">
            <span className="text-sm text-gray-600">{learningConfig.studentNumber?("학생 번호 "+learningConfig.studentNumber):"학습 자료"}</span>
            <button type="button" onClick={reload} disabled={loading || busy} className="text-teal-800 underline text-sm p-1">
              {loading?"확인 중…":"자료 확인"}
            </button>
          </div>
          {hasNewLesson && <div className="rounded-lg bg-teal-50 p-3 mb-4 text-sm" role="status">
            새 자료 ‘{latest?.knowledge_title}’이 왔어요. 지금 쓰는 글은 이 탭에 남아요.
            <button disabled={busy} className="block text-teal-800 underline font-bold" onClick={()=>{
              if(confirm("새 자료로 넘어갈까요? 이전 자료를 다시 열면 쓰던 글을 이어 쓸 수 있어요."))holdLesson(latest);
            }}>새 자료 열기</button>
          </div>}
          {!selectedKnowledge ? (
            <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4">
              <p className="text-sm text-yellow-800">
                선생님이 학습 자료를 선택하면 여기에 표시됩니다.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {!learningConfig.studentNumber && <form onSubmit={event=>{event.preventDefault();join()}}>
                <label htmlFor="student-number" className="block text-sm font-medium text-gray-700 mb-1">학생 번호</label>
                <div className="flex gap-2 flex-wrap">
                  <input id="student-number" type="number" min="1" max="999" required inputMode="numeric" autoComplete="off"
                    className="flex-1 min-w-0 w-20 px-3 py-2 border border-gray-300 rounded-lg" placeholder="1~999" value={number}
                    onChange={e=>{if(/^[1-9]\d{0,2}$/.test(e.target.value)||!e.target.value)setNumber(e.target.value)}}/>
                  <button type="submit" disabled={!number || loading} className="rounded-lg bg-teal-800 text-white px-3 py-2 disabled:bg-gray-400">
                    {resuming?"내 활동 이어가기":"활동 시작"}
                  </button>
                </div>
                {resuming && <p className="text-sm mt-1">다른 사람이 쓰던 기기라면 이전 활동을 먼저 지워 주세요.</p>}
                {notice && <p className="text-sm text-red-800 mt-1" role="alert">{notice}</p>}
              </form>}

              <div className="lesson-facts bg-blue-50 border border-blue-200 rounded-lg p-4 space-y-3">
                <div>
                  <span className="text-xs font-medium text-blue-700">학습 자료</span>
                  <p className="text-sm font-semibold text-gray-800 mt-1">{selectedKnowledge.knowledge_title}</p>
                </div>
                <div>
                  <span className="text-xs font-medium text-blue-700">학년</span>
                  <p className="text-sm text-gray-800 mt-1">{selectedKnowledge.grade}</p>
                </div>
                <div>
                  <span className="text-xs font-medium text-blue-700">과목</span>
                  <p className="text-sm text-gray-800 mt-1">{selectedKnowledge.subject}</p>
                </div>
                {selectedKnowledge.area && (
                  <div>
                    <span className="text-xs font-medium text-blue-700">영역</span>
                    <p className="text-sm text-gray-800 mt-1">{selectedKnowledge.area}</p>
                  </div>
                )}
                <div>
                  <span className="text-xs font-medium text-blue-700">성취기준</span>
                  <p className="text-sm text-gray-800 mt-1">
                    {selectedKnowledge.achievement_standard_text || selectedKnowledge.learning_objective}
                  </p>
                </div>
              </div>

              {selectedKnowledge.knowledge_content && <details className="rounded-lg bg-stone-50 border p-3" key={selectedKnowledge.id}>
                <summary className="cursor-pointer text-teal-900 font-bold">자료 읽기</summary>
                <p className="mt-3 text-sm leading-relaxed whitespace-pre-wrap break-words max-h-64 overflow-y-auto">{selectedKnowledge.knowledge_content}</p>
              </details>}
              {/* 평가 루브릭 표시 */}
              {selectedKnowledge.rubric && (
                <div className="bg-green-50 border border-green-200 rounded-lg p-4">
                  <h3 className="text-sm font-bold text-green-800 mb-3">📊 평가 루브릭</h3>
                  <div className="space-y-2 text-xs">
                    <div>
                      <span className="font-semibold text-green-700">상 수준:</span>
                      <p className="text-gray-700 mt-1">{selectedKnowledge.rubric.high}</p>
                    </div>
                    <div>
                      <span className="font-semibold text-green-700">중 수준:</span>
                      <p className="text-gray-700 mt-1">{selectedKnowledge.rubric.medium}</p>
                    </div>
                    <div>
                      <span className="font-semibold text-green-700">하 수준:</span>
                      <p className="text-gray-700 mt-1">{selectedKnowledge.rubric.low}</p>
                    </div>
                  </div>
                </div>
              )}

              <div className="bg-green-50 border border-green-200 rounded-xl p-3 sm:p-4">
                <h3 className="font-semibold text-green-800 mb-2 flex items-center text-sm sm:text-base">
                  <span className="mr-2">🛡️</span> 안전 수칙
                </h3>
                <ul className="text-xs sm:text-sm text-green-700 space-y-1">
                  <li>• 이름이나 연락처는 쓰지 마세요.</li>
                  <li>• 학습 목표에 맞는 질문만 해주세요</li>
                  <li>• 제출한 글은 선생님이 확인할 수 있어요.</li>
                  <li>• 선생님이 질문을 확인한 뒤 OpenAI에 보내 답을 받아요.</li>
                </ul>
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="lg:col-span-2 space-y-4 sm:space-y-6 order-2 lg:order-2">
            <ChatInterface key={JSON.stringify(["chat",learningConfig.studentNumber,selectedKnowledge?.id])}
              learningConfig={learningConfig}
              onConversationCreate={addConversation}
              conversations={conversations}
              knowledgeId={selectedKnowledge?.id||""}
              onRefresh={confirmAnswers} refreshing={loading}
              knowledgeTitle={selectedKnowledge?.knowledge_title || ""} // 선택된 학습 자료 전달
            />
        <StudentEssay key={JSON.stringify(["essay",learningConfig.studentNumber,selectedKnowledge?.id])}
          addConversation={addConversation}
          updateConversation={updateConversation}
          onSubmitting={setBusy}
          studentNumber={learningConfig.studentNumber}
          grade={learningConfig.grade}
          subject={learningConfig.subject}
          learningObjective={learningConfig.learningObjective}
          conversations={conversations}
          selectedKnowledgeId={selectedKnowledge?.id || selectedKnowledge?.__backendId || ""}
          selectedKnowledgeTitle={selectedKnowledge?.knowledge_title || ""}
        />
      </div>
    </div>
  );
}

