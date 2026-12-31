import { z } from 'zod'

export function assessmentTools(tool) {
  return {
    school_standards: tool(
      'school_standards',
      '단원을 가르친다고 하거나 성취기준·평가를 부탁하면 반드시 가장 먼저 한 번 부릅니다. 학년, 과목, 단원 말을 있는 그대로 넣으세요. 프로그램이 고시에서 후보를 골라 카드로 묻고 선생님의 선택을 기다립니다. 비서는 수업 폴더봇에게 부탁하세요. 선택이 없으면 멈추고 안내만 전하세요. 번호와 원문은 직접 쓰지 마세요.',
      { query: z.string() }
    ),
    school_assessment: tool(
      'school_assessment',
      '선생님이 카드에서 고른 뒤 한 번 부릅니다. 교사용 평가와 학생용 활동지를 한글 문서 두 개로 만듭니다. 고른 항목을 반영하여 task에는 평가 과제(140자 이내), high·middle·low에는 관찰할 수 있는 상·중·하 초안(각 90자 이내)을 한 줄씩 씁니다. activity에는 학생이 할 탐구 활동을 한 줄로 씁니다(140자 이내). 분수 덧셈과 뺄셈의 식과 정답은 프로그램이 만들고 검산합니다. 번호, 원문, 교과서 지문, 계산식과 답은 쓰지 마세요. 다른 문서 도구로 대신하지 마세요.',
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
