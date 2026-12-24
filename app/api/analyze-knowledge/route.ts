import { permit, ask } from "@/lib/openai";
import { NextRequest, NextResponse } from "next/server";

import { getStandardsBySubjectGradeAndArea, isGradeInRange, type CurriculumStandard } from "@/lib/curriculum";
import { readFile } from "fs/promises";
import { join } from "path";

export async function POST(request: NextRequest) {
  try {
    if(!permit(Object.fromEntries(request.headers.entries())))return NextResponse.json({error:'잠시 후에 다시 시도해 주세요.'},{status:429});
    const body = await request.json();
    const { content, grade, subject } = body;

    if (!content || !grade || !subject) {
      return NextResponse.json(
        { error: "필수 파라미터가 누락되었습니다." },
        { status: 400 }
      );
    }

    // 성취기준 데이터 로드 (서버 사이드)
    let curriculumData: CurriculumStandard[] = [];
    try {
      const filePath = join(process.cwd(), "public", "data", "curriculum-standards.json");
      const fileContents = await readFile(filePath, "utf-8");
      curriculumData = JSON.parse(fileContents) as CurriculumStandard[];
    } catch (error) {
      console.error("성취기준 데이터 파일 읽기 오류:", error);
      return NextResponse.json(
        { error: "성취기준 데이터를 불러올 수 없습니다." },
        { status: 500 }
      );
    }

    // 교사가 선택한 교과와 학년에 맞는 성취기준 필터링
    const normalizeSubject = (s: string) => s.trim().replace(/\s+/g, "");
    const normalizedSubject = normalizeSubject(subject);
    
    const standards = curriculumData.filter((item) => {
      const matchesSubject = normalizeSubject(item.교과) === normalizedSubject;
      const matchesGrade = isGradeInRange(grade, item.학년);
      return matchesSubject && matchesGrade;
    });
    
    if (standards.length === 0) {
      return NextResponse.json(
        { error: `해당 학년(${grade})/과목(${subject})에 대한 성취기준을 찾을 수 없습니다.` },
        { status: 404 }
      );
    }

    // 성취기준 목록을 문자열로 변환
    const standardsText = standards
      .map((s, idx) => `${idx + 1}. [${s.영역}] ${s.성취기준}`)
      .join("\n");

    // 1단계: 성취기준 분석 (교사가 선택한 교과의 성취기준 중에서 찾기)
    const analysisPrompt = `당신은 초등학교 교육과정 전문가입니다.

학년: ${grade}
과목: ${subject}

다음은 해당 학년/과목의 성취기준 목록입니다:
${standardsText}

다음 학습 내용을 분석하여 가장 적합한 성취기준을 찾아주세요:

${content}

응답 형식 (JSON):
{
  "achievement_standard": "가장 적합한 성취기준 코드 (예: [4사02-02])",
  "achievement_standard_text": "성취기준 전체 텍스트",
  "area": "영역명",
  "explanation": "왜 이 성취기준이 적합한지 간단한 설명"
}`;

    const analysisData=await ask(analysisPrompt,true);
    const standard=standards.find(x=>x.성취기준===analysisData.achievement_standard_text ||
      (typeof analysisData.achievement_standard==='string' && analysisData.achievement_standard.length>4 && x.성취기준.includes(analysisData.achievement_standard)));
    if(!standard)throw Error('invalid');
    analysisData.achievement_standard_text=standard.성취기준;
    analysisData.area=standard.영역;
    // 2단계: 평가 루브릭 생성
    const rubricPrompt = `당신은 초등학교 평가 전문가입니다.

학년: ${grade}
과목: ${subject}
성취기준: ${analysisData.achievement_standard_text}

위 성취기준에 맞는 평가 루브릭을 상/중/하 3단계로 작성해주세요.
각 단계는 한 문장으로 간결하게 작성해주세요.

응답 형식 (JSON):
{
  "rubric": {
    "high": "상 수준 평가 기준 한 문장",
    "medium": "중 수준 평가 기준 한 문장",
    "low": "하 수준 평가 기준 한 문장"
  }
}`;

    const rubricData=await ask(rubricPrompt,true);
    if(!rubricData.rubric?.high||!rubricData.rubric.medium||!rubricData.rubric.low)throw Error('rubric');
    return NextResponse.json({
      achievement_standard: analysisData.achievement_standard,
      achievement_standard_text: analysisData.achievement_standard_text,
      area: analysisData.area,
      explanation: analysisData.explanation,
      rubric: rubricData.rubric,
    });
  } catch(error:any) {
    return NextResponse.json({error:error.message==="private"?"이름이나 연락처를 지워 주세요.":"지금은 AI 답변을 받을 수 없습니다. 잠시 후 다시 시도해 주세요."},{status:503});
  }
}
