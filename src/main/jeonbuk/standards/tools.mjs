import { z } from 'zod'

export function assessmentTools(tool) {
  return {
    school_standards: tool(
      'school_standards',
      '단원을 가르친다고 하거나 성취기준·평가를 부탁하면 반드시 가장 먼저 한 번 부릅니다. 학년, 과목, 단원 말을 있는 그대로 넣으세요. 프로그램이 고시에서 후보를 골라 카드로 묻고 선생님의 선택을 기다립니다. 만능봇은 수업 폴더봇에게 부탁하세요. 선택이 없으면 멈추고 안내만 전하세요. 번호와 원문은 직접 쓰지 마세요.',
      { query: z.string() }
    ),
    school_assessment: tool(
      'school_assessment',
      '카드에서 고른 뒤 한 번 불러 교사용 평가와 학생용 활동지를 한글 파일 두 개로 만듭니다. 고른 기준에 맞춰 task에 평가 과제, activity에 학생의 탐구 활동을 한 줄씩 씁니다(각 140자 이내). high·middle·low에 관찰할 수 있는 상·중·하 행동을 한 줄씩 씁니다(각 90자 이내). 하(low)는 어떤 도움을 받으면 학생이 어디까지 할 수 있는지 구체적으로 적으세요. 분수 덧셈과 뺄셈의 식과 정답은 프로그램이 만들고 검산합니다. 번호, 원문, 교과서 지문, 계산식과 답은 쓰지 마세요. 다른 문서 도구로 대신하지 마세요.',
      {
        task: z.string(),
        high: z.string(),
        middle: z.string(),
        low: z.string(),
        activity: z.string().optional()
      }
    )
  }
}
