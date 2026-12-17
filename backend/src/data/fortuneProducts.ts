/**
 * 운세 상품 정보 데이터
 *
 * 이 파일을 수정하여 상품 가격 및 정보를 관리합니다.
 * 변경 후 서버 재시작이 필요합니다.
 */

import { FortuneCategory, FortuneProductType, ChatEntitlementDays } from '../types/fortune';

/**
 * 문서형 운세 상품의 기준 판매가 (KRW)
 * 문서형 최종 결제 금액은 아래 기준가와 DISCOUNT_RATES 조합으로 계산된다.
 */
export const DOCUMENT_PRICES: Record<FortuneCategory, number> = {
  // TRADITIONAL
  [FortuneCategory.SAJU]: 3800,
  [FortuneCategory.NEW_YEAR]: 3800,
  [FortuneCategory.MONEY]: 3800,
  [FortuneCategory.HAND]: 3800,
  [FortuneCategory.FACE]: 3800,
  [FortuneCategory.TOJEONG]: 3800,

  // ASK (대부분 문서형 없음)
  [FortuneCategory.BREAK_UP]: 5000,        // 기본값
  [FortuneCategory.CAR_PURCHASE]: 3000,    // 차구매: 기본값
  [FortuneCategory.BUSINESS]: 5000,        // 사업운: 기본값
  [FortuneCategory.INVESTMENT]: 5000,      // 투자 상담: 기본값
  [FortuneCategory.LOVE]: 5000,            // 연애운: 기본값
  [FortuneCategory.DREAM]: 5000,           // 꿈해몽: 기본값
  [FortuneCategory.LUCKY_NUMBER]: 5000,    // 행운번호: 기본값
  [FortuneCategory.MOVING]: 3000,          // 이사: 기본값
  [FortuneCategory.TRAVEL]: 5000,          // 여행운: 기본값
  [FortuneCategory.COMPATIBILITY]: 5000,   // 궁합: 기본값
  [FortuneCategory.TAROT]: 15000,          // 타로: 기본값
  [FortuneCategory.CAREER]: 5000,          // 직장운: 기본값
  [FortuneCategory.LUCKY_DAY]: 5000,       // 길일: 기본값
  [FortuneCategory.NAMING]: 5000,          // 작명: 기본값

  // DAILY
  [FortuneCategory.DAILY]: 5000,           // 오늘의 운세: 기본값
};

/**
 * Document discount rates (0–100). Chat top-ups use global prices, not this table.
 */
export const DISCOUNT_RATES: Record<
  FortuneCategory,
  {
    documentDiscountRate?: number;
    defaultDiscountRate?: number;
  }
> = {
  [FortuneCategory.SAJU]: { documentDiscountRate: 50 },
  [FortuneCategory.NEW_YEAR]: { documentDiscountRate: 50 },
  [FortuneCategory.MONEY]: { documentDiscountRate: 50 },
  [FortuneCategory.HAND]: { documentDiscountRate: 50 },
  [FortuneCategory.FACE]: { documentDiscountRate: 50 },
  [FortuneCategory.TOJEONG]: { documentDiscountRate: 50 },
  [FortuneCategory.BREAK_UP]: { documentDiscountRate: 0, defaultDiscountRate: 100 },
  [FortuneCategory.CAR_PURCHASE]: { documentDiscountRate: 0, defaultDiscountRate: 100 },
  [FortuneCategory.BUSINESS]: { documentDiscountRate: 0, defaultDiscountRate: 100 },
  [FortuneCategory.INVESTMENT]: { documentDiscountRate: 0, defaultDiscountRate: 100 },
  [FortuneCategory.LOVE]: { documentDiscountRate: 0, defaultDiscountRate: 100 },
  [FortuneCategory.DREAM]: { documentDiscountRate: 0, defaultDiscountRate: 100 },
  [FortuneCategory.LUCKY_NUMBER]: { documentDiscountRate: 0, defaultDiscountRate: 100 },
  [FortuneCategory.MOVING]: { documentDiscountRate: 0, defaultDiscountRate: 100 },
  [FortuneCategory.TRAVEL]: { documentDiscountRate: 0, defaultDiscountRate: 100 },
  [FortuneCategory.COMPATIBILITY]: { documentDiscountRate: 0, defaultDiscountRate: 100 },
  [FortuneCategory.TAROT]: { documentDiscountRate: 0, defaultDiscountRate: 100 },
  [FortuneCategory.CAREER]: { documentDiscountRate: 0, defaultDiscountRate: 100 },
  [FortuneCategory.LUCKY_DAY]: { documentDiscountRate: 0, defaultDiscountRate: 100 },
  [FortuneCategory.NAMING]: { documentDiscountRate: 0, defaultDiscountRate: 100 },
  [FortuneCategory.DAILY]: { documentDiscountRate: 0 },
};

/** Chat pass lengths (days). Billable extension = 24h x days on User.chatUsableUntil */
export const CHAT_ENTITLEMENT_DAYS: readonly ChatEntitlementDays[] = [1, 7, 30];

/** Global chat top-up prices (KRW) */
const CHAT_TOPUP_AMOUNTS: Record<ChatEntitlementDays, number> = {
  1: 900,
  7: 5900,
  30: 9900,
};

export function getChatEntitlementAmount(days: ChatEntitlementDays): number {
  return CHAT_TOPUP_AMOUNTS[days];
}

export const PRODUCT_DESCRIPTIONS: Record<
  FortuneProductType,
  (categoryName: string, duration?: number) => string
> = {
  [FortuneProductType.CHAT_SESSION]: (categoryName: string, duration = 600) => {
    const minutes = duration / 60;
    return `${categoryName} 전문가와 ${minutes}분간 실시간 상담`;
  },
  [FortuneProductType.DOCUMENT_REPORT]: (categoryName: string) => {
    return `${categoryName} 상세 분석 리포트`;
  },
};

/**
 * 상품명 템플릿
 */
export const PRODUCT_NAMES: Record<
  FortuneProductType,
  (categoryName: string) => string
> = {
  [FortuneProductType.CHAT_SESSION]: (categoryName: string) => {
    return `${categoryName} 채팅 상담`;
  },
  [FortuneProductType.DOCUMENT_REPORT]: (categoryName: string) => {
    return `${categoryName} 리포트`;
  },
};

/**
 * 카테고리 한글명 매핑
 */
export const CATEGORY_NAMES: Record<FortuneCategory, string> = {
  // TRADITIONAL
  [FortuneCategory.SAJU]: '사주',
  [FortuneCategory.NEW_YEAR]: '신년운세',
  [FortuneCategory.MONEY]: '횡재수 & 금전운',
  [FortuneCategory.HAND]: '손금',
  [FortuneCategory.FACE]: '관상',
  [FortuneCategory.TOJEONG]: '토정비결',

  // ASK
  [FortuneCategory.BREAK_UP]: '헤어진 연인 재회',
  [FortuneCategory.CAR_PURCHASE]: '차구매',
  [FortuneCategory.BUSINESS]: '사업운',
  [FortuneCategory.INVESTMENT]: '투자 상담',
  [FortuneCategory.LOVE]: '연애운',
  [FortuneCategory.DREAM]: '꿈해몽',
  [FortuneCategory.LUCKY_NUMBER]: '행운번호(로또)',
  [FortuneCategory.MOVING]: '이사',
  [FortuneCategory.TRAVEL]: '여행운 & 방향',
  [FortuneCategory.COMPATIBILITY]: '궁합',
  [FortuneCategory.TAROT]: '타로',
  [FortuneCategory.CAREER]: '직장운',
  [FortuneCategory.LUCKY_DAY]: '길일',
  [FortuneCategory.NAMING]: '작명',

  // DAILY
  [FortuneCategory.DAILY]: '오늘의 운세',
};

/**
 * 문서형 상품 상세 이름 (카테고리명과 다를 수 있음)
 */
export const DOCUMENT_PRODUCT_NAMES: Record<FortuneCategory, string> = {
  // TRADITIONAL
  [FortuneCategory.SAJU]: '사주팔자',
  [FortuneCategory.NEW_YEAR]: '신년운세',
  [FortuneCategory.MONEY]: '횡재수 & 금전운',
  [FortuneCategory.HAND]: '손금',
  [FortuneCategory.FACE]: '관상',
  [FortuneCategory.TOJEONG]: '토정비결',

  // ASK (대부분 문서형 없음, 기본값 사용)
  [FortuneCategory.BREAK_UP]: '헤어진 연인 재회 리포트',
  [FortuneCategory.CAR_PURCHASE]: '차구매 리포트',
  [FortuneCategory.BUSINESS]: '사업운 리포트',
  [FortuneCategory.INVESTMENT]: '투자 상담 리포트',
  [FortuneCategory.LOVE]: '연애운 리포트',
  [FortuneCategory.DREAM]: '꿈해몽 리포트',
  [FortuneCategory.LUCKY_NUMBER]: '행운번호 리포트',
  [FortuneCategory.MOVING]: '이사 리포트',
  [FortuneCategory.TRAVEL]: '여행운 리포트',
  [FortuneCategory.COMPATIBILITY]: '궁합 리포트',
  [FortuneCategory.TAROT]: '타로 리포트',
  [FortuneCategory.CAREER]: '직장운 리포트',
  [FortuneCategory.LUCKY_DAY]: '길일 리포트',
  [FortuneCategory.NAMING]: '작명',

  // DAILY
  [FortuneCategory.DAILY]: '오늘의 운세',
};

/**
 * 채팅형 상품 상세 이름 (카테고리명과 다를 수 있음)
 */
export const CHAT_PRODUCT_NAMES: Partial<Record<FortuneCategory, string[]>> = {
  [FortuneCategory.BREAK_UP]: ['헤어진 연인 재회'],
  [FortuneCategory.BUSINESS]: ['사업운'],
  [FortuneCategory.INVESTMENT]: ['투자 상담'],
  [FortuneCategory.CAR_PURCHASE]: ['차구매'],
  [FortuneCategory.DREAM]: ['꿈해몽'],
  [FortuneCategory.LUCKY_NUMBER]: ['행운번호(로또)'],
  [FortuneCategory.MOVING]: ['이사'],
  [FortuneCategory.TRAVEL]: ['여행운 & 방향'],
  [FortuneCategory.COMPATIBILITY]: ['궁합'],
  [FortuneCategory.LOVE]: ['연애운'],
  // 기타 카테고리는 기본 카테고리명 사용
};

/** 대화·연결 문서가 없는 세션에서만 표시하고 대화 기록에는 저장하지 않는다. */
export const INITIAL_CHAT_GUIDES: Record<FortuneCategory, string> = {
  SAJU: '사주로 내 성향을 알아보고 싶으신가요? 요즘 고민하는 선택이 있다면 그 이야기부터 시작해도 좋습니다.',
  NEW_YEAR: '어느 해의 운세가 궁금하신가요? 계획이 없어도 일이나 돈처럼 관심 가는 분야부터 살펴볼 수 있습니다.',
  MONEY: '돈을 모으는 일과 지출을 줄이는 일 중 어디부터 살펴볼까요? 궁금한 점을 자유롭게 적어주세요.',
  HAND: '손목부터 손가락 아래까지 밝게 찍은 손바닥 사진을 보내거나 선의 위치와 모양을 글로 설명해 주세요. 선을 찾는 방법부터 물어보셔도 됩니다.',
  FACE: '표정이나 첫인상에서 궁금한 점을 알려주세요. 밝은 곳에서 찍은 정면 사진이나 글로 설명한 특징을 바탕으로 살펴볼 수 있습니다.',
  TOJEONG: '토정비결로 어느 해의 흐름을 살펴볼까요? 특히 궁금한 달이나 일정이 있다면 함께 알려주세요.',
  BREAK_UP: '다시 연락할지, 마음을 정리할지 고민되시나요? 마지막 대화가 떠오르면 그때 오간 말부터 들려주세요.',
  CAR_PURCHASE: '차를 사는 게 좋을지 고민되시나요? 차종이나 견적을 정하기 전이라면 차가 필요한 이유부터 살펴볼 수 있습니다.',
  BUSINESS: '사업 아이디어를 검토하는 단계인가요, 운영 중에 고민이 생기셨나요? 지금 가장 궁금한 점을 적어주세요.',
  INVESTMENT: '투자를 시작할지, 유지할지 고민되시나요? 아직 정한 게 없다면 감당할 수 있는 위험부터 살펴볼 수 있습니다.',
  LOVE: '새로운 만남부터 지금의 관계까지, 연애에서 가장 궁금한 점을 알려주세요.',
  DREAM: '꿈에서 가장 선명하게 기억나는 장면은 무엇인가요? 깼을 때 어떤 기분이었는지도 알려주세요.',
  LUCKY_NUMBER: '재미로 로또 번호를 한 조합 골라볼까요? 넣거나 빼고 싶은 숫자가 있다면 적어주세요. 모든 조합의 당첨 확률은 같습니다.',
  MOVING: '이사를 할지부터 고민 중이신가요? 후보지나 날짜가 정해졌다면 함께 알려주세요.',
  TRAVEL: '여행지나 날짜를 정하지 않아도 괜찮습니다. 여행 시기와 방향 중 무엇부터 살펴볼까요?',
  COMPATIBILITY: '어떤 사이의 궁합이 궁금하신가요? 서로 잘 맞는지 살펴보고 싶은 상황부터 이야기해 주세요.',
  TAROT: '타로로 풀어 보고 싶은 고민을 알려주세요. 뽑은 카드가 있다면 이름과 방향도 함께 적어주세요.',
  CAREER: '취업이나 이직, 지금 하는 일에서 궁금한 점을 알려주세요. 아직 방향을 정하지 못한 고민도 좋습니다.',
  LUCKY_DAY: '어떤 일을 위한 날짜를 찾으시나요? 가능한 기간이 있다면 연도와 함께 알려주세요.',
  NAMING: '사람 이름, 상호, 활동명 중 어떤 이름을 지을까요? 원하는 느낌이나 후보가 있다면 함께 알려주세요.',
  DAILY: '오늘은 무엇을 먼저 챙기고 싶으신가요? 특별한 일정이 없어도 하루를 어떻게 보낼지 함께 살펴볼 수 있습니다.',
};

/** 자료가 없는 첫 화면에서도 바로 보낼 수 있는 사용자 요청이다. */
export const INITIAL_CHAT_QUESTIONS: Record<FortuneCategory, string[]> = {
  SAJU: ['사주에서 강점을 읽는 방법을 알려주세요.', '오행의 균형을 일상에 적용하는 예시를 들어주세요.'],
  NEW_YEAR: ['올해 일과 돈의 흐름을 함께 살피는 기준을 알려주세요.', '새해 계획을 분기별로 나누는 예시를 보여주세요.'],
  MONEY: ['매달 돈이 새는 곳을 찾는 방법을 알려주세요.', '뜻밖의 수입이 생길 때 쓸 돈과 남길 돈을 구분해 주세요.'],
  HAND: ['손바닥에서 주요 선을 찾는 방법을 알려주세요.', '손금이 선명하게 보이는 촬영 방법을 알려주세요.'],
  FACE: ['표정에 따라 첫인상이 달라지는 예시를 들어주세요.', '관상 사진을 찍을 때 조명과 각도를 짚어주세요.'],
  TOJEONG: ['토정비결의 월별 흐름을 읽는 방법을 알려주세요.', '주의가 필요한 달에 일정을 조정하는 예시를 들어주세요.'],
  BREAK_UP: ['다시 연락하지 말아야 할 신호를 알려주세요.', '그리움과 재회할 이유를 구분해 주세요.'],
  CAR_PURCHASE: ['차를 사기 전에 따져볼 월 유지비를 정리해 주세요.', '차 구입과 대중교통 이용을 비교하는 기준을 알려주세요.'],
  BUSINESS: ['창업 전에 실제 수요를 확인할 방법을 알려주세요.', '손익분기점을 간단한 예시로 계산해 주세요.'],
  INVESTMENT: ['생활비와 투자금을 나누는 기준을 알려주세요.', '손실을 감당할 수 있는지 점검하는 방법을 알려주세요.'],
  LOVE: ['새 인연을 만날 기회를 늘리는 방법을 알려주세요.', '호감과 단순한 친절을 구분할 때 볼 신호를 알려주세요.'],
  DREAM: ['꿈이 잘 기억나지 않을 때 떠올리는 방법을 알려주세요.', '같은 꿈도 기분에 따라 달라지는 해석을 비교해 주세요.'],
  LUCKY_NUMBER: ['재미로 로또 번호 한 조합을 추천해 주세요.', '번호가 고르게 퍼지면 당첨 확률이 달라지는지 짚어주세요.'],
  MOVING: ['지금 이사할지 더 기다릴지 판단하는 기준을 알려주세요.', '이사 비용에서 놓치기 쉬운 항목을 정리해 주세요.'],
  TRAVEL: ['여행운을 볼 때 떠날 시기를 고르는 기준을 알려주세요.', '여행 방향을 정할 때 출발지가 왜 중요한지 설명해 주세요.'],
  COMPATIBILITY: ['두 사람의 생활 방식이 잘 맞는지 알아볼 질문을 추천해 주세요.', '갈등이 생길 때 서로의 대화 방식을 비교할 기준을 알려주세요.'],
  TAROT: ['타로로 고민을 풀기 좋은 질문 예시를 들어주세요.', '카드의 정방향과 역방향이 갖는 의미를 설명해 주세요.'],
  CAREER: ['나에게 맞는 직무를 좁혀 가는 방법을 알려주세요.', '이직할 때 연봉 외에 비교할 조건을 정리해 주세요.'],
  LUCKY_DAY: ['길일을 고를 때 먼저 확인할 조건을 알려주세요.', '좋은 날과 실제 일정이 맞지 않을 때 대안을 제안해 주세요.'],
  NAMING: ['이름 후보를 발음과 뜻으로 비교하는 방법을 알려주세요.', '기억하기 쉬운 상호를 짓는 기준을 알려주세요.'],
  DAILY: ['오늘 할 일의 우선순위를 정하는 방법을 알려주세요.', '오늘 중요한 대화 전에 점검할 한 가지를 알려주세요.'],
};
