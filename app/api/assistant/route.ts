import { permit } from "@/lib/openai";
import { NextRequest, NextResponse } from "next/server";
import { generateAIResponse } from "@/lib/assistant";

export async function POST(request: NextRequest) {
  try {
    if(!permit(Object.fromEntries(request.headers.entries())))return NextResponse.json({error:'잠시 후에 다시 시도해 주세요.'},{status:429});
    const body = await request.json();
    const { question, subject, grade, learningObjective, knowledgeContent } = body;

    if (!question || !subject || !grade || !learningObjective) {
      return NextResponse.json(
        { error: "필수 파라미터가 누락되었습니다." },
        { status: 400 }
      );
    }

    // RAG: 지식 내용을 컨텍스트로 전달
    const response = await generateAIResponse(
      question,
      subject,
      grade,
      learningObjective,
      knowledgeContent || "" // 교사가 업로드한 지식 내용
    );

    return NextResponse.json({ response });
  } catch(error:any) {
    return NextResponse.json({error:error.message==="private"?"이름이나 연락처를 지워 주세요.":"지금은 AI 답변을 받을 수 없습니다. 잠시 후 다시 시도해 주세요."},{status:503});
  }
}
