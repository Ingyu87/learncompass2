import { permit, ask } from "@/lib/openai";
import { NextRequest, NextResponse } from "next/server";


export async function POST(request: NextRequest) {
  try {
    if(!permit(Object.fromEntries(request.headers.entries())))return NextResponse.json({error:'잠시 후에 다시 시도해 주세요.'},{status:429});
    const body = await request.json();
    const { essay, grade, subject, learningObjective } = body;

    if (!essay || !grade || !subject || !learningObjective) {
      return NextResponse.json(
        { error: "필수 파라미터가 누락되었습니다." },
        { status: 400 }
      );
    }

    const prompt = `당신은 초등학교 ${grade} 학생의 학습 내용을 분석하여 마인드맵을 생성하는 전문가입니다.

과목: ${subject}
학습 목표: ${learningObjective}

학생이 작성한 글:
${essay}

위 글을 분석하여 마인드맵 구조를 JSON 형식으로 생성해주세요.

마인드맵 구조:
- root: 중심 주제 (학습 목표와 관련된 핵심 개념)
- children: 주요 하위 주제들 (3-5개)
- 각 하위 주제의 children: 세부 내용들 (각 2-4개)

응답 형식 (JSON만 반환):
{
  "root": {
    "name": "중심 주제명",
    "children": [
      {
        "name": "주요 주제 1",
        "children": [
          {"name": "세부 내용 1"},
          {"name": "세부 내용 2"}
        ]
      },
      {
        "name": "주요 주제 2",
        "children": [
          {"name": "세부 내용 1"},
          {"name": "세부 내용 2"}
        ]
      }
    ]
  }
}

중요:
- JSON 형식만 반환하세요 (설명 없이)
- 학생이 작성한 글의 핵심 내용을 반영하세요
- 학습 목표와 관련된 내용을 중심으로 구성하세요
- 초등학생 수준에 맞게 간단하고 명확하게 작성하세요`;

    const mindmapData=await ask(prompt,true);
    if (!mindmapData.root?.name||!Array.isArray(mindmapData.root.children))throw Error('invalid');
    return NextResponse.json({ mindmap: mindmapData });
  } catch(error:any) {
    return NextResponse.json({error:error.message==="private"?"이름이나 연락처를 지워 주세요.":"지금은 AI 답변을 받을 수 없습니다. 잠시 후 다시 시도해 주세요."},{status:503});
  }
}
