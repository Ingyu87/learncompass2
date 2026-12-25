"use client";

import { useState, useEffect } from "react";
import ChatInterface from "@/components/ChatInterface";
import StudentEssay from "@/components/StudentEssay";
import { useFirebase } from "@/hooks/useFirebase";

export default function StudentInterface() {
  const [learningConfig, setLearningConfig] = useState({
    studentNumber: "",
    grade: "",
    subject: "",
    learningObjective: "",
  });
  const { conversations, addConversation } = useFirebase({ studentName: learningConfig.studentNumber });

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
            {learningConfig.studentNumber && <button className="ml-auto text-xs text-teal-800 underline" onClick={()=>{
              if(confirm("이 탭에서 활동을 끝낼까요? 제출한 질문과 글은 선생님이 확인할 수 있어요.")){
                sessionStorage.removeItem("compass-check");
                sessionStorage.removeItem("teacherAccessToken");
                location.reload();
              }
            }}>활동 끝내기</button>}
          </h2>
          
          {hasNewLesson && <div className="rounded-lg bg-teal-50 p-3 mb-4 text-sm" role="status">
            새 학습 자료가 왔어요. 쓰던 글을 먼저 저장하세요.
            <button className="block text-teal-800 underline font-bold" onClick={()=>{
              if(confirm("새 자료로 넘어가면 제출하지 않은 글은 사라져요. 바꿀까요?"))holdLesson(latest);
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
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  학생 번호 <span className="text-red-500">*</span>
                </label>
                <input
                  type="number"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                  placeholder="1~999 사이의 번호"
                  min="1"
                  max="999"
                  required
                  value={learningConfig.studentNumber}
                  onChange={(e) =>
                    {if (/^[1-9]\d{0,2}$/.test(e.target.value) || !e.target.value) setLearningConfig({ ...learningConfig, studentNumber: e.target.value })}
                  }
                />
                {!learningConfig.studentNumber && (
                  <p className="text-xs text-red-500 mt-1">학생 번호를 입력해야 질문할 수 있습니다.</p>
                )}
              </div>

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
              knowledgeContent={selectedKnowledge?.knowledge_content || ""} // RAG: 선택된 지식 내용 전달
              knowledgeTitle={selectedKnowledge?.knowledge_title || ""} // 선택된 학습 자료 전달
            />
        <StudentEssay key={JSON.stringify(["essay",learningConfig.studentNumber,selectedKnowledge?.id])}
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

