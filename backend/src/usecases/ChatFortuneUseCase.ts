import { sajuExcerpt, sajuHistory } from '../utils/sajuConsultation';
/**
 * 채팅형 운세 UseCase
 */
import { PrismaClient } from '@prisma/client';
import { FortuneSession } from '../entities/FortuneSession';
import { ConversationLog } from '../entities/ConversationLog';
import { IFortuneSessionRepository } from '../repositories/IFortuneSessionRepository';
import { IConversationLogRepository } from '../repositories/IConversationLogRepository';
import { FortuneGPTService } from '../services/FortuneGPTService';
import { IdGenerator } from '../utils/idGenerator';
import { ChatResponse, FortuneCategory, FortuneErrorCode, isChatResponseV2, SessionMode } from '../types/fortune';
import { routeTopic, topicHistory } from '../utils/categoryDetection';
import { INITIAL_CHAT_GUIDES } from '../data/fortuneProducts';
import { CustomError } from '../middlewares/errorHandler';
import { buildMeaninglessChatResponse, isMeaninglessChatInput } from '../utils/chatInputGuard';
import {
  ADMIN_PAYMENT_BYPASS_REMAINING_SECONDS,
  getAdminPaymentBypassUntil,
  isAdminRole,
} from '../utils/adminPaymentBypass';

export class ChatFortuneUseCase {
  constructor(
    private readonly sessionRepository: IFortuneSessionRepository,
    private readonly logRepository: IConversationLogRepository,
    private readonly gptService: FortuneGPTService,
    private readonly prisma: PrismaClient,
  ) {}

  async execute(
    sessionId: string,
    userInput: string,
    userId: string,
    image?: {
      mimeType: string;
      base64Data: string;
      filename?: string;
    },
  ): Promise<{ response: ChatResponse; session: FortuneSession; effectiveRemainingSeconds: number }> {
    const requestedAt = new Date();
    // 세션 조회
    let session = await this.sessionRepository.findById(sessionId);
    if (!session) {
      throw new CustomError(
        '세션을 찾을 수 없습니다.',
        404,
        'SESSION_NOT_FOUND' as FortuneErrorCode,
      );
    }
    if (session.userId !== userId) {
      throw new CustomError('권한이 없습니다.', 403, 'AUTH_REQUIRED' as FortuneErrorCode);
    }

    if (session.mode !== SessionMode.CHAT) {
      throw new CustomError('채팅 세션이 아닙니다.', 400, 'INVALID_REQUEST' as FortuneErrorCode);
    }

    const now = new Date();
    const userRow = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { chatUsableUntil: true, role: true },
    });
    const isAdmin = isAdminRole(userRow?.role);
    const until = isAdmin ? getAdminPaymentBypassUntil(now) : userRow?.chatUsableUntil;
    const accountSec =
      isAdmin
        ? ADMIN_PAYMENT_BYPASS_REMAINING_SECONDS
        : until && until.getTime() > now.getTime()
          ? Math.floor((until.getTime() - now.getTime()) / 1000)
        : 0;

    console.log('[채팅 요청] 세션·계정 상태:', {
      sessionId: session.id,
      isActive: session.isActive,
      chatUsableUntil: until?.toISOString(),
      accountSec,
      adminPaymentBypass: isAdmin,
    });

    if (!session.isActive && until && until.getTime() > now.getTime()) {
      const revivedSession = new FortuneSession(
        session.id,
        session.userId,
        session.category,
        session.mode,
        accountSec,
        true,
        session.createdAt,
        until,
        session.formType,
        session.userInput,
        session.userData,
        until,
      );

      await this.sessionRepository.update(revivedSession);
      session = revivedSession;
    }

    if (!session.isActive) {
      throw new CustomError(
        '세션이 종료되었습니다.',
        400,
        'SESSION_EXPIRED' as FortuneErrorCode,
        { requiresPayment: false },
      );
    }

    if (!isAdmin && (!until || until.getTime() <= now.getTime())) {
      throw new CustomError(
        '채팅 이용 가능 시간이 만료되었습니다. 이용권을 구매해 주세요.',
        400,
        'SESSION_TIME_EXPIRED' as FortuneErrorCode,
        {
          requiresPayment: true,
          remainingTime: 0,
          productType: 'CHAT',
        },
      );
    }

    const startTime = Date.now();

    const bridge = session.userData?.documentBridge;
    const logs = await this.logRepository.findBySessionId(sessionId);
    const { current, byTopic } = topicHistory(logs, session.category, bridge ? bridge.attachedAt ?? '' : undefined);
    const route = routeTopic(userInput, current, session.category);
    // 첨부에 대한 연애·재물 등 세부 요청은 현재 사진을 해석하는 범위다.
    const photoDetail = image && [FortuneCategory.MONEY, FortuneCategory.LOVE, FortuneCategory.CAREER].includes(route.category)
      && !/말고|대신|전환|바꿔|돌아/.test(userInput);
    const activeCategory = photoDetail ? current : route.category;
    if (image && (current !== activeCategory || ![FortuneCategory.HAND, FortuneCategory.FACE].includes(activeCategory))) {
      throw new CustomError('사진은 손금 또는 관상으로 전환한 뒤 첨부해 주세요.', 400, 'INVALID_REQUEST');
    }
    if (image && !userInput.trim()) userInput = activeCategory === FortuneCategory.HAND
      ? '첨부한 손바닥 사진을 봐주세요.' : '첨부한 얼굴 사진을 봐주세요.';

    const originalTopic = activeCategory === session.category;
    const history = byTopic.get(activeCategory) ?? [];
    let previousContext = sajuHistory(history);
    // 다른 주제에 이전 문서·요청을 넘기지 않는다. 문서 전용 세션은 별도 명식도 재사용하지 않는다.
    let userData = bridge ? undefined : session.userData;
    if (originalTopic && bridge) {
      // 세션에 원문을 복사하지 않고 매번 소유권과 만료를 확인한다.
      const document = typeof bridge.sourceDocumentId === 'string'
        ? await this.prisma.documentResult.findFirst({
            where: { id: bridge.sourceDocumentId, userId, category: session.category, expiresAt: { gt: now } },
            select: { content: true, title: true },
          })
        : null;
      if (!document) previousContext = '';
      userData = { documentBridge: {
        title: document?.title,
        excerpt: document && sajuExcerpt(document.content, userInput, previousContext),
      } };
    }
    const seedContext =
      originalTopic && !bridge && session.userInput && session.userInput.trim() && session.userInput.trim() !== userInput.trim()
        ? [
            '이 세션은 아래 초기 요청으로 시작되었다. 현재 질문이 후속 질문이라면 이 초기 요청의 핵심 맥락을 잊지 말고 함께 반영하라.',
            `초기 요청: ${session.userInput.trim()}`,
          ].join('\n')
        : undefined;

    const effectivePreviousContext = [seedContext, previousContext].filter(Boolean).join('\n\n') || undefined;
    let chatResponse: ChatResponse;
    try {
      if (!image && isMeaninglessChatInput(userInput)) {
        chatResponse = buildMeaninglessChatResponse();
      } else if (!image && route.clarify) {
        chatResponse = { message: '어떤 주제로 바꿀까요? 궁금한 운세나 고민을 적어주세요.', nextQuestions: [] };
      } else if (!image && route.bare && !(originalTopic && bridge) && !history.length) {
        chatResponse = { message: INITIAL_CHAT_GUIDES[activeCategory], nextQuestions: [] };
      } else {
        chatResponse = await this.gptService.generateChatResponse(
          activeCategory, userInput, effectivePreviousContext, userData, image,
        );
      }
      // 실제 응답과 저장 기록에서 동일한 주제를 사용한다. 모델의 메타데이터를 신뢰하지 않는다.
      chatResponse = { ...chatResponse, activeCategory };
    } catch (error: any) {
      console.error('[채팅 응답 생성] AI 서비스 실패:', error);
      
      // AI 할당량 초과
      if (error?.status === 429 || error?.message?.includes('quota') || error?.message?.includes('할당량')) {
        throw new CustomError(
          '현재 상담 요청이 많습니다. 잠시 후 다시 시도해주세요.',
          429,
          'AI_QUOTA_EXCEEDED' as FortuneErrorCode,
          {
            requiresPayment: false,
            retryAfter: 60, // 60초 후 재시도 권장
          },
        );
      }
      
      // AI 생성 실패
      throw new CustomError(
        '운세 응답 생성에 실패했습니다. 잠시 후 다시 시도해주세요.',
        500,
        'AI_GENERATION_FAILED' as FortuneErrorCode,
        {
          requiresPayment: false,
        },
      );
    }

    {
      // 생성 중 다른 리포트로 전환했다면 뒤늦은 답변을 새 대화에 섞지 않는다.
      const latest = await this.sessionRepository.findById(sessionId);
      const current = latest?.userData?.documentBridge;
      if (!latest || latest.userId !== userId || current?.sourceDocumentId !== bridge?.sourceDocumentId
        || current?.attachedAt !== bridge?.attachedAt) {
        throw new CustomError('상담 문서가 바뀌었습니다. 현재 문서를 확인해 주세요.', 409, 'INVALID_REQUEST');
      }
    }
    const endTime = Date.now();
    const elapsedTime = Math.ceil((endTime - startTime) / 1000);

    const userAfter = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { chatUsableUntil: true, role: true },
    });
    const isAdminAfter = isAdminRole(userAfter?.role);
    const untilAfter = isAdminAfter ? getAdminPaymentBypassUntil() : userAfter?.chatUsableUntil;
    const effectiveRemainingSeconds =
      isAdminAfter
        ? ADMIN_PAYMENT_BYPASS_REMAINING_SECONDS
        : untilAfter && untilAfter.getTime() > Date.now()
          ? Math.floor((untilAfter.getTime() - Date.now()) / 1000)
        : 0;

    if (effectiveRemainingSeconds > 0 && effectiveRemainingSeconds <= 30) {
      chatResponse.suggestPayment = true;
      if (isChatResponseV2(chatResponse)) {
        chatResponse.message =
          (chatResponse.message || '') +
          `\n\n⏰ 계정 채팅 이용 시간이 ${effectiveRemainingSeconds}초 남았습니다. 1일/7일/30일 이용권을 구매해 이어가실 수 있습니다.`;
      }
    }

    const logId = IdGenerator.generateConversationLogId();
    const log = ConversationLog.create(
      logId,
      sessionId,
      userInput,
      JSON.stringify(chatResponse),
      elapsedTime,
      false,
    );

    await this.logRepository.create(log, requestedAt);

    return {
      response: chatResponse,
      session,
      effectiveRemainingSeconds,
    };
  }
}
