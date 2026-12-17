import { FortuneCategory as Category } from '../types/fortune';
import type { ConversationLog } from '../entities/ConversationLog';

// 단순 언급은 전환이 아니다. 복합 명칭과 모호한 일상 명사를 구분한다.
const names: Record<Category, string> = {
  SAJU: '사주팔자|사주명리|사주',
  NEW_YEAR: '신년운세|새해운세|새해운|신년운|올해운세|내년운세|신년',
  MONEY: '횡재수&금전운|금전운|재물운|재운|횡재수|돈운',
  HAND: '손금운세|손바닥사진|손금사진|손금|수상학',
  FACE: '관상운세|얼굴사진|관상사진|관상|얼굴운',
  TOJEONG: '토정비결|토정',
  BREAK_UP: '헤어진연인재회|재회운|재회|이별운',
  CAR_PURCHASE: '(?:자동차|차량|신차|차)(?:구매|구입)운?',
  BUSINESS: '사업운|창업운|사업상담|창업상담|사업|창업',
  INVESTMENT: '투자상담|투자운|주식운|투자',
  LOVE: '연애운|애정운|연애상담|연애',
  DREAM: '꿈해몽|꿈풀이|꿈해석|해몽|꿈',
  LUCKY_NUMBER: '행운번호\\(로또\\)|로또번호|행운번호|로또|행운의숫자',
  MOVING: '이사운|이사상담|이사',
  TRAVEL: '여행운&방향|여행운|여행상담|여행',
  COMPATIBILITY: '궁합운|궁합',
  TAROT: '타로카드|타로|타롯',
  CAREER: '직장운|직업운|취업운|이직운|승진운|진로운|이직상담|직장상담|진로상담|이직|취업',
  LUCKY_DAY: '길일추천|길일|택일',
  NAMING: '작명|개명운|이름짓기|이름풀이',
  DAILY: '오늘의운세|오늘운세|오늘의운|오늘운',
};

const rules = Object.values(Category).map(category => {
  const name = '(?:' + names[category] + ')';
  const request = '(?:좀|으로|로|을|를|도|은|는|이|가|나|보기|상담|풀이|얘기|이야기|관련|다시|부터){0,5}';
  const intention = '(?:(?:보|하|받|알아보|물어보|알)고싶|원해|원합니다|가능|할래|할게|받을수|할수|봐주실수|궁금)';
  const action = '(?:' + intention + '|넘어|해줄|해주|부탁드|이어|시작|봐|볼게|볼께|보자|보려|봐줄|봅시다|보여|알려|풀이해|해석해|해주세요|해줘|부탁|바꿔|변경|전환|돌아|볼래|볼까|볼수|어때|어떤|추천)';
  return {
    category,
    bare: new RegExp('^' + name + request + '(?:요|주세요|' + intention + '(?:어|어요|요|해요|합니다|할까요|있나요|습니다|은데요)?|볼(?:게|께|래)(?:요)?|보자|봐줄래요?|봐주실수있나요|전환(?:해줘|해주세요)?|변경(?:해줘|해주세요)?|부탁(?:해요|드립니다)?|(?:봐|해|알려|보여|해석해|바꿔)(?:줘|줘요|주세요|주실래요)?|돌아가(?:자|요)?)?$'),
    method: new RegExp('^' + name + '(?:으로|로|에서|상으로|사진|을보고|을보면)'),
    consultation: new RegExp('^' + name + '(?:에대한|관련|으로|로)?상담(?!.*(?:아니|싫|안할|안해|필요없))'),
    direct: new RegExp('^' + name + request + action),
    ending: new RegExp(name + request + action + '.{0,12}$'),
  };
});

export function savedTopic(output: unknown, fallback: Category): Category {
  try {
    const record = typeof output === 'string' ? JSON.parse(output) : output;
    return Object.values(Category).includes(record?.activeCategory) ? record.activeCategory : fallback;
  } catch { return fallback; }
}

export function routeTopic(input: string, current: Category, original: Category) {
  let text = input.replace(/[\s.!?？。~ㅋㅎ]+/g, '').replace(/^.*(?:말고|그만하고|그만두고|그만|됐고|접고|아니고|대신)/, '')
    .replace(/^(?:이제는?|그럼|그러면|이번에는?|다시|아까|원래|저기|제|내(?!년)|나의|저의|혹시|근데)+/, '');
  if (/^다른주제로(?:바꿔|전환|변경|넘어|가자|할래|$)/.test(text)) {
    return { category: current, clarify: true };
  }
  text = text.replace(/^다른주제로/, '');
  if (/^(?:리포트|보고서|원문|처음주제|처음상담|주제)(?:로|으로|얘기로|내용으로)?(?:돌아|다시|이어|복귀)/.test(text)) {
    return { category: original, bare: true };
  }
  if (!text || /^(?:다른(?:운세|주제|상담|거)|주제(?:를)?(?:변경|바꿔|전환))/.test(text)) {
    return { category: current, clarify: true };
  }
  const bare = rules.find(rule => rule.bare.test(text));
  if (bare) return { category: bare.category, bare: true };
  if (/꿈(?:을?꿨|을?꾸었|이었|인데|해몽|풀이|에서|속에서)|(?:하는|가는|나는|지는|온|간|던|꾼)꿈(?:이|을|이에요|$)/.test(text)
      && !/꿈(?:해몽|풀이)?(?:은|을)?(?:아니|싫|그만)/.test(text)) {
    return { category: Category.DREAM };
  }
  const label = text.match(/^([^,:，]+)[,:，]/)?.[1];
  const prefix = label && rules.find(rule => rule.bare.test(label));
  if (prefix) return { category: prefix.category };
  // ‘손금으로 재물운도 봐줘’의 상담 수단은 손금이다.
  const method = rules.find(rule => [Category.HAND, Category.FACE, Category.TAROT, Category.SAJU].includes(rule.category)
    && rule.method.test(text));
  if (method) return { category: method.category };
  const match = rules.find(rule => rule.consultation.test(text) || rule.direct.test(text)) ?? rules.find(rule => rule.ending.test(text));
  if (match) return { category: match.category };
  if (current === Category.TAROT && /^(?:이직|퇴사|취업|전직|여행)/.test(text)) return { category: current };
  if (/^(?:이직|퇴사|취업|전직)(?:하고싶|하려고|할까|을?고민|할지)/.test(text)) return { category: Category.CAREER };
  if (/^(?:여행을?가려고|여행지가궁금|여행을?계획)/.test(text)) return { category: Category.TRAVEL };
  if (/^(?:손바닥|손금|얼굴|관상)사진(?:을)?(?:어떻게|올|첨부|전송|보내|보낼|찍|업로드|보고|봐|보여|분석|풀이)/.test(text)) {
    return { category: /^(얼굴|관상)/.test(text) ? Category.FACE : Category.HAND };
  }
  return { category: current };
}

/** 문서 연결 이전 기록과 다른 주제의 답은 다음 턴에 사용하지 않는다. */
export function topicHistory(logs: ConversationLog[], original: Category, attachedAt?: string) {
  const since = attachedAt === undefined ? -Infinity : Date.parse(attachedAt);
  const turns = logs.filter(log => log.userInput && log.createdAt.getTime() >= since);
  const byTopic = new Map<Category, ConversationLog[]>();
  let current = original;
  for (const log of turns) {
    current = savedTopic(log.aiOutput, original);
    if (!byTopic.has(current)) byTopic.set(current, []);
    byTopic.get(current)!.push(log);
  }
  return { current, byTopic };
}
