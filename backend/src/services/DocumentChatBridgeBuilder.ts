import {
  DocumentChatBridgeContext,
  DocumentChatFollowupRule,
  DocumentChatTopicCard,
  DocumentResponse,
  FortuneCategory,
} from '../types/fortune';

function normalizeText(value: string, maxLength = 280): string {
  const normalized = value.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, maxLength - 1).trim()}…`;
}

function sliceParagraphs(content: string): string[] {
  return content
    .split(/\n{2,}/)
    .map((item) => item.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function extractQuarterBlock(content: string, quarter: '1분기' | '2분기' | '3분기' | '4분기'): string | null {
  const escaped = quarter.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = content.match(
    new RegExp(`${escaped}[\\s\\S]*?(?=(?:\\n\\n(?:1분기|2분기|3분기|4분기))|$)`, 'm'),
  );

  return match?.[0]?.trim() || null;
}

function uniqueQuestions(items: string[]): string[] {
  return [...new Set(items.map((item) => item.trim()).filter(Boolean))].slice(0, 5);
}

const followups: Record<FortuneCategory, string> = {
  SAJU: '리포트에서 제 강점을 살리려면 지금 무엇부터 바꾸면 될까요?',
  NEW_YEAR: '직업운과 금전운을 함께 보면 어느 달에 움직이고 언제 지출을 줄일까요?',
  MONEY: '고정비와 비상금을 고려하면 어디서부터 지출을 줄여야 할까요?',
  HAND: '손금 사진에서 실제로 보이는 특징과 해석을 구분해 주세요.',
  FACE: '사진의 각도나 표정에 따라 해석이 달라질 부분은 무엇인가요?',
  TOJEONG: '월별 흐름에서 중요한 일정과 겹치는 주의 시기를 짚어 주세요.',
  BREAK_UP: '상대의 경계를 존중하면서 연락을 멈춰야 할 신호가 뭘까요?',
  CAR_PURCHASE: '월 유지비까지 포함해 지금 구입과 연기를 비교해 주세요.',
  BUSINESS: '매출이 예상보다 늦어지면 어떤 비용부터 보류할까요?',
  INVESTMENT: '생활비를 제외하고 감당할 수 있는 손실 한도를 어떻게 정할까요?',
  LOVE: '부담 없이 마음을 확인할 대화 예시를 알려 주세요.',
  DREAM: '꿈에서 느낀 감정이 최근 고민과 어떻게 이어지는지 살펴볼까요?',
  LUCKY_NUMBER: '추천 번호를 재미로만 활용할 기준을 알려 주세요.',
  MOVING: '이사 비용과 통근 시간을 함께 비교하려면 무엇이 필요할까요?',
  TRAVEL: '예산과 이동 시간을 고려해 어떤 일정을 줄이면 좋을까요?',
  COMPATIBILITY: '갈등이 반복될 때 서로 합의할 규칙을 어떻게 정할까요?',
  TAROT: '카드의 조언을 이번 주에 실천할 행동으로 바꿔 주세요.',
  CAREER: '지금 직장에 남는 경우와 이직하는 경우의 조건을 비교해 주세요.',
  LUCKY_DAY: '추천일에 일정이 안 되면 대체 날짜를 어떻게 고를까요?',
  NAMING: '후보 이름을 발음과 뜻, 실제 사용 편의성으로 비교해 주세요.',
  DAILY: '오늘 남은 일정에서 가장 먼저 챙길 한 가지는 무엇일까요?',
};

function reportQuestions(category: FortuneCategory, document: DocumentResponse) {
  const month = document.summary.match(/(?<!\d)(?:1[0-2]|[1-9])월/)?.[0];
  const advice = document.advice.find(line => line.trim() && line.length <= 70);
  const invitation = document.chatPrompt?.trim() || '';
  const userQuestion = invitation.length <= 100 && /[?？]$/.test(invitation)
    && !/결제|홍시|이용권|상담을 원|알려주|알려 주|궁금하신|하시겠|어떠세요/.test(invitation);
  return uniqueQuestions([
    userQuestion ? invitation : '',
    followups[category],
    month ? `${month}에 기회와 위험을 구분할 실제 신호는 무엇인가요?` : '',
    advice ? `“${advice}”를 제 상황에 적용하려면 무엇부터 확인할까요?` : '',
    '리포트의 주의사항 중 결정을 보류해야 하는 조건을 알려 주세요.',
  ]).slice(0, 3);
}

export class DocumentChatBridgeBuilder {
  build(params: {
    category: FortuneCategory;
    userInput: string;
    userData?: Record<string, any>;
    document: DocumentResponse;
  }): DocumentChatBridgeContext {
    const { category, document } = params;
    const paragraphs = sliceParagraphs(document.content);
    const detail = paragraphs[1] || document.content;

    const topicCards = this.buildTopicCards(category, document, paragraphs);
    const followupMap = this.buildFollowupMap(category);
    const riskNotes = uniqueQuestions([
      ...document.warnings.map((item) => normalizeText(item, 180)),
      ...topicCards.flatMap((card) => card.watchouts),
    ]).slice(0, 6);

    return {
      anchorSummary: normalizeText(document.summary, 420),
      topicCards,
      followupMap: topicCards.some(card => card.topic === '1월')
        ? [...followupMap.slice(0, 3), ...topicCards.slice(1).map(card => ({ topic: card.topic, keywords: [card.topic] }))]
        : followupMap,
      riskNotes: riskNotes.length > 0 ? riskNotes : [normalizeText(detail, 180)],
    };
  }

  private buildTopicCards(
    category: FortuneCategory,
    document: DocumentResponse,
    paragraphs: string[],
  ): DocumentChatTopicCard[] {
    const baseCards: DocumentChatTopicCard[] = [
      {
        topic: 'overall',
        summary: normalizeText(document.summary, 220),
        signals: [normalizeText(paragraphs[0] || document.content, 240)],
        watchouts: document.warnings.slice(0, 2).map((item) => normalizeText(item, 180)),
        openLoops: [
          '문서에서 가장 강하게 본 흐름이 실제 상황과 어떻게 맞물리는지 추가 확인이 필요하다.',
        ],
        recommendedQuestions: reportQuestions(category, document),
      },
    ];

    if (category === 'NEW_YEAR' || category === 'TOJEONG') {
      const months = document.content.split(/\n+(?=[ \t]*\[)/).filter(block => /^\s*\[(?:1[0-2]|[1-9])월\]/.test(block));
      if (months.length) {
        return [...baseCards, ...months.map(block => {
          const topic = block.slice(block.indexOf('[') + 1, block.indexOf(']'));
          return {
            topic,
            summary: normalizeText(block, 220),
            signals: [normalizeText(block, 240)],
            watchouts: [],
            openLoops: [],
            recommendedQuestions: [`${topic}에 계획을 진행할 조건과 멈출 조건을 비교해 주세요.`],
          };
        })];
      }
    }

    if (category === 'NEW_YEAR') {
      const quarterCards = (['1분기', '2분기', '3분기', '4분기'] as const)
        .map((quarter) => {
          const block = extractQuarterBlock(document.content, quarter);
          if (!block) return null;

          return {
            topic: quarter,
            summary: normalizeText(block, 220),
            signals: [normalizeText(block, 240)],
            watchouts: document.warnings.slice(0, 2).map((item) => normalizeText(item, 180)),
            openLoops: [`${quarter}에 실제로 어떤 선택을 해야 흐름을 살릴 수 있는지 추가 확인이 필요하다.`],
            recommendedQuestions: uniqueQuestions([
              `${quarter}에 가장 조심해야 할 건 뭐예요?`,
              `${quarter}에 기회가 오는 시점은 언제예요?`,
            ]),
          } satisfies DocumentChatTopicCard;
        })
        .filter(Boolean) as DocumentChatTopicCard[];

      return [
        ...baseCards,
        {
          topic: 'timing',
          summary: normalizeText(
            [
              extractQuarterBlock(document.content, '1분기'),
              extractQuarterBlock(document.content, '2분기'),
              extractQuarterBlock(document.content, '3분기'),
              extractQuarterBlock(document.content, '4분기'),
            ]
              .filter(Boolean)
              .join(' '),
            260,
          ),
          signals: quarterCards.slice(0, 2).map((card) => card.summary),
          watchouts: document.warnings.slice(0, 3).map((item) => normalizeText(item, 180)),
          openLoops: ['올해 흐름 중 어떤 분기가 실제 체감과 가장 가까운지 채팅에서 좁혀봐야 한다.'],
          recommendedQuestions: uniqueQuestions([
            '올해는 어느 분기가 제일 중요해요?',
            '지금 제 상황이면 어느 분기에 승부를 봐야 할까요?',
          ]),
        },
        ...quarterCards,
      ];
    }

    return [
      ...baseCards,
      {
        topic: 'timing',
        summary: normalizeText(paragraphs.slice(1, 3).join(' '), 240),
        signals: document.advice.slice(0, 2).map((item) => normalizeText(item, 180)),
        watchouts: document.warnings.slice(0, 2).map((item) => normalizeText(item, 180)),
        openLoops: ['좋은 흐름이 언제 강해지고 약해지는지 세부 시점 확인이 필요하다.'],
        recommendedQuestions: uniqueQuestions([
          '언제가 가장 중요한 시기예요?',
          '지금 바로 움직여도 되는 흐름인가요?',
        ]),
      },
      {
        topic: 'risk',
        summary: normalizeText(document.warnings.join(' '), 220),
        signals: document.warnings.slice(0, 3).map((item) => normalizeText(item, 180)),
        watchouts: document.warnings.slice(0, 3).map((item) => normalizeText(item, 180)),
        openLoops: ['위험 신호가 실제 현재 상황과 얼마나 맞물리는지 구체화가 필요하다.'],
        recommendedQuestions: uniqueQuestions([
          '지금 가장 조심해야 할 리스크는 뭐예요?',
          '이건 피할 수 있는 흐름인가요?',
        ]),
      },
    ];
  }

  private buildFollowupMap(category: FortuneCategory): DocumentChatFollowupRule[] {
    const baseRules: DocumentChatFollowupRule[] = [
      { topic: 'overall', keywords: ['전체', '전반', '총평', '흐름'] },
      { topic: 'timing', keywords: ['언제', '시기', '몇 월', '분기', '타이밍'] },
      { topic: 'risk', keywords: ['조심', '주의', '위험', '문제', '불안'] },
    ];

    if (category === 'NEW_YEAR') {
      return [
        ...baseRules,
        { topic: '1분기', keywords: ['1분기', '초반', '연초', '1월', '2월', '3월'] },
        { topic: '2분기', keywords: ['2분기', '봄', '4월', '5월', '6월'] },
        { topic: '3분기', keywords: ['3분기', '여름', '7월', '8월', '9월'] },
        { topic: '4분기', keywords: ['4분기', '하반기', '연말', '10월', '11월', '12월'] },
      ];
    }

    return baseRules;
  }
}
