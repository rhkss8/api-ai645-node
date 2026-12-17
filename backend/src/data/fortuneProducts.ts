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
  SAJU: '사주에서 가장 궁금한 점이나 지금 고민하는 선택을 알려주세요.',
  NEW_YEAR: '몇 년의 운세가 궁금하신가요? 그해에 계획한 일이 있다면 함께 적어주세요.',
  MONEY: '지금 가장 고민되는 돈 문제는 무엇인가요? 예정된 지출이나 입금일이 있으면 함께 알려주세요.',
  HAND: '손목부터 손가락 아래까지 밝게 찍은 손바닥 사진을 보내주세요. 사진 대신 궁금한 선의 위치와 모양을 글로 설명해도 됩니다.',
  FACE: '밝은 곳에서 찍은 정면 사진을 보내거나 궁금한 표정과 특징을 글로 설명해 주세요. 어떤 상황에서의 인상이 궁금하신가요?',
  TOJEONG: '어느 해의 흐름을 볼까요? 특히 궁금한 달이나 중요한 일정을 알려주세요.',
  BREAK_UP: '마지막으로 어떤 대화를 나누셨나요? 지금 다시 연락할지, 마음을 정리할지 등 고민되는 점을 알려주세요.',
  CAR_PURCHASE: '차가 필요한 이유와 구매를 망설이는 부분을 알려주세요. 견적이 있다면 월 납입액부터 적어도 좋습니다.',
  BUSINESS: '어떤 사업을 하고 계시거나 준비 중인가요? 지금 내려야 할 결정을 알려주세요.',
  INVESTMENT: '어떤 투자 결정을 고민하시나요? 이 돈이 다시 필요한 시점이 있다면 함께 알려주세요.',
  LOVE: '지금 어떤 관계에서 무엇이 가장 궁금하신가요? 최근 기억에 남은 대화부터 적어도 좋습니다.',
  DREAM: '꿈에서 가장 선명하게 기억나는 장면은 무엇인가요? 깼을 때 어떤 기분이었는지도 알려주세요.',
  LUCKY_NUMBER: '넣거나 빼고 싶은 숫자가 있나요? 없으면 “한 조합 추천해 주세요”라고 적어주세요. 모든 조합의 당첨 확률은 같습니다.',
  MOVING: '이사나 매매를 두고 어떤 선택을 고민하시나요? 계약 만기나 입주 예정일을 함께 알려주세요.',
  TRAVEL: '어디로 언제 떠날 계획인가요? 후보지가 여러 곳이라면 함께 적어주세요.',
  COMPATIBILITY: '두 분은 어떤 사이인가요? 잘 맞는지 궁금했던 구체적인 상황을 들려주세요.',
  TAROT: '카드로 풀어 보고 싶은 질문과 뽑은 카드 이름을 알려주세요. 방향을 안다면 함께 적어주세요.',
  CAREER: '현재 일에서 무엇을 바꾸고 싶으신가요? 고민 중인 선택지가 있다면 함께 알려주세요.',
  LUCKY_DAY: '어떤 일을 위한 날짜인가요? 연도를 포함해 가능한 기간을 알려주세요.',
  NAMING: '사람 이름, 상호, 활동명 중 어떤 이름을 지을까요? 성씨나 원하는 느낌이 있다면 함께 알려주세요.',
  DAILY: '오늘 가장 신경 쓰이는 일정이나 결정할 일이 무엇인가요?',
};
