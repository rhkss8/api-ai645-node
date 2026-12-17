import { sajuQuickQuestions } from './sajuResponse';

// 추천은 누르면 사용자 입력이 된다. 저장된 예전 응답도 동일한 기준으로 읽는다.
export function isUserRequest(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > 120) return false;
  if (/홍시|이용권|결제해|상담을 원|궁금하신|계시|하셨|했나요|였나요|이었나요|으신|드릴까요|보실래|주실|주시겠|업로드했|첨부했|보냈어요|보냈습니다|사진에서 실제로 보이는|현재 (?:예산|연봉|직업|상황)은/.test(value)) return false;
  if (/내용증명|손해배상|셨는지|느꼈던|무엇인지 (?:정리|비교)|잔여 타임|실시간|예약 가능 여부|무엇인지 비교|나눈 대화|마지막(?:으로 남긴| 대화)|거절당한 상황|피하고 싶은 환경|있었는지|했는지|였는지|구체적인 표현을 바탕/.test(value)) return false;
  const text = value.trim().replace(/[.?!？]$/, '');
  if (/(?:알려|설명해)\s*주세요$/.test(text)) {
    return /방법|하는 법|기준|차이|예시|뜻|의미|이유|조건|순서|용어|산식|한 가지|신호|대안|주의사항|대처법|어떻게|무엇|왜/.test(text);
  }
  return /(?:써|작성해|비교해|정리해|추천해|구분해|계산해|분석해|풀어|짚어|들어|바꿔|보여|제안해|살펴봐|해석해)\s*주세요$/.test(text)
    || /(?:될까요|할까요|좋을까요|신호가 뭘까요|무엇일까요|어떻게 하나요|(?:신호|방법|기준|차이|부분)은 무엇인가요|줄일까요|볼까요|고를까요|흐름인가요|필요한가요)$/.test(text);
}

export function chatSuggestions(message: unknown, items: unknown, category?: string, input = ''): string[] {
  if (typeof message !== 'string' || !message.trim() || !Array.isArray(items)) return [];
  // 대화 예시 속 물음표는 상담자가 사용자에게 한 확인 질문이 아니다.
  const direct = message.replace(/‘[^’\n]*’|“[^”\n]*”|"[^"\n]*"/g, '')
    .replace(/^[•*-]\s+.*(?:까|지)[?？]$/gm, '');
  if (/[?？]|(?:알려|적어|보내|말해|올려|들려|첨부해|촬영해|설명해)\s*주(?:세요|십시오|시면)|흐리게 촬영|흐릿|판독이 어렵|정보가 부족|판단하기 어렵|재촬영|다시 찍|확인이 필요합니다/.test(direct)) return [];
  const candidates = category === 'SAJU' ? sajuQuickQuestions(items) : items.filter(isUserRequest).filter(item => /주세요[.!]?$/.test(item.trim()));
  const key = (s: string) => s.replace(/[\s.?!？]/g, '');
  const seen = new Set([key(input ?? '')]);
  return candidates.map(s => s.trim()).filter(s => {
    // 비교 대상이나 지출 내역을 모델이 스스로 알 수 없다. 사용자가 바로
    // 적용할 수 있는 방법·예시만 제안하고, 자유 입력 계산 요청은 그대로 둔다.
    if (category && category !== 'SAJU') {
      if (/특정 (?:음력|월)|겪고 있는|최근 해결한|서면 제안서의|현재 고민 중인|어려운 이유|정기 지출 내역|간격을 비교/.test(s)) return false;
      const standalone = /방법|하는 법|기준|예시|산식|계산식|체크리스트|문구|대화문|메시지|표현법|연습법|장단점|어감|발음|상징|뜻|대처법|어떻게|대안|주의사항|순서|구별|구분하/.test(s);
      if (!standalone) return false;
    }
    const id = key(s);
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  }).slice(0, 2);
}
