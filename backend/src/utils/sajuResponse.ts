import { sajuNatal } from './sajuCalendar';

type Profile = Record<string, unknown>;

// 생시가 없어도 연·월·일이 계산되면 삼주다. 연결 문서는 현재 프로필의 명식으로 재해석하지 않는다.
function hasSajuChart(profile: Profile = {}): boolean {
  return !profile.documentBridge && typeof sajuNatal(profile) === 'object';
}

const fortuneTerm = /사주|명식|원국|(?<![가-힣])세운(?! )|월운|대운|일주(?!일|일간)|시주|(?<![0-9가-힣])일간|오행|십신|(?<![가-힣])재성|(?<![가-힣])관성|비겁(?!하|한)|식상(?!하|한)|인성의 기운|기운(?:이|의|을|은|상|으로)|길운|흉운|길일|길흉|사주팔자|운세|변동수|이동수(?!단)|역마|(?:직장|재물|금전|연애|건강|사업|이직|승진|직업|이동|취업|결혼|합격|문서)운|운의 흐름|(?<![가-힣])운(?:이|은|을|세|의)|길한 시기|길합니다|흉합니다/;
const prediction = /당신|고객님|본인|귀하|님께|님은|님에게|올해|이번 달|다가오|앞으로|타고난|운세상|사주상|작용|발현|강하|강해|강한|들어오|따르|따라|유리|불리|예고|시기입니다|시기다/;
const explanation = /뜻(?:하|합|입|은|이)|의미(?:하|합|입|는|가)|가리[키킵]|표현|용어|말합니다|말이|지시[는가]|단정할 수 없|알 수 없|확인할 수 없|판단할 수 없|참고용/;

/** 명식 미산출 시 일반 용어 설명과 출처가 확인된 문장만 예외로 둔다. */
function unsupportedReading(sentence: string, excerpt?: string): boolean {
  // 운세를 배제한 계산과 예언이 아니라는 설명은 개인 운세 주장이 아니다.
  const claim = sentence.replace(/^(?:사주|변동수|이동수|운세)(?:(?:를|을|는|은)?\s*(?:제외하고|빼고|배제하고)|(?:와|과)\s*(?:무관하게|관계없이|상관없이))\s*/, '');
  if (!fortuneTerm.test(claim)) return false;
  if (/(?:뜻|의미|지시|말)(?:이|가|는|은)?\s*아(?:닙니다|니에요|니다)[.!]?$/.test(claim)
    && !/(?:강하|따르|들어오|작용|운세상)/.test(claim)) return false;
  if (/운세(?:만으로|에만) (?:판단|결정|의존)하지|운세(?:는| 풀이는) 참고용/.test(sentence)
    && !prediction.test(sentence)) return false;
  if (excerpt && /리포트|원문|보고서/.test(sentence)) {
    const quote = sentence.match(/[“"'‘]([^”"'’]+)[”"'’]/)?.[1];
    if (quote && excerpt.includes(quote) && !prediction.test(sentence.replace(quote, ''))) return false;
  }
  if (/(?:생년월일|생시|명식|출생 정보).{0,20}(?:필요합니다|확인해 주세요|알려주세요|확인할 수 없습니다|알 수 없습니다|판단하기 어렵습니다)[.!?]?$/.test(sentence)) return false;
  return prediction.test(sentence) || !explanation.test(sentence);
}

export function groundedSajuMessage(message: string, profile: Profile = {}): string {
  if (hasSajuChart(profile)) return message;
  const bridge = profile.documentBridge as { excerpt?: string } | undefined;
  const excerpt = typeof bridge?.excerpt === 'string' ? bridge.excerpt : undefined;
  let removedReading = false;
  const kept = message.split(/\n+/).map(paragraph => paragraph.split(/(?<=[.!?。])\s+/)
    .filter(sentence => {
      if (unsupportedReading(sentence, excerpt)) {
        removedReading = true;
        return false;
      }
      if (!removedReading) return true;
      // 근거가 사라진 뒤에는 독립적으로 읽을 수 있는 수치 계산·확인 질문·주의만 남긴다.
      return /\d[\d,.]*\s*(?:만\s*원|원|시간|분|일|%)/.test(sentence)
        && /나누|곱하|합계|계산|기준|당 |차이|추가됩니다/.test(sentence)
        || /(?:인가요|있나요|계신가요|셨나요|있을까요)[?？]$/.test(sentence)
        || /(?:확인|비교|점검|검토)(?:해 보세요|하세요|하십시오|해야 합니다)[.!]?$/.test(sentence)
        || /운세(?:만으로|에만) (?:판단|결정|의존)하지/.test(sentence);
    }).join(' ')).filter(Boolean);
  return kept.join('\n\n').trim() || (bridge
    ? '연결한 리포트에서 궁금한 문장을 알려주세요. 그 문장의 뜻과 실제 선택에 적용할 수 있는 범위를 설명하겠습니다.'
    : '지금 정보로는 개인 운세를 판단할 수 없습니다. 사주 풀이를 원하시면 생년월일과 양력·음력 여부를 알려주세요.');
}

// 모델이 선택하는 요청의 문구를 서버에서 제한한다. '현재 연봉을 설명해 주세요' 같은
// 상담자의 역질문은 같은 존댓말 어미를 사용해도 사용자 입력으로 복사하지 않는다.
export const SAJU_FOLLOWUPS = [
  '두 선택지의 장단점을 비교해 주세요.',
  '결정하기 전에 확인할 조건을 정리해 주세요.',
  '제 상황에 적용한 예를 들어 주세요.',
  '계산에 사용한 가정과 산식을 설명해 주세요.',
  '리포트에 나온 용어를 쉽게 설명해 주세요.',
];

export function sajuQuickQuestions(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  const requests = items.filter((item): item is string => typeof item === 'string')
    .map(item => item.trim().replace(/[.!]?$/, '.'))
    .filter(item => SAJU_FOLLOWUPS.includes(item)
      || /^(?:(?:교통비|세금|근무 시간|비용|시간|추가 비용)(?:를|을) (?:포함해|반영해) )?두 선택지를 비교해 주세요\.$/.test(item));
  return [...new Set(requests)];
}
