/**
 * 운세 세션 생성 UseCase
 */
import { PrismaClient } from '@prisma/client';
import { IdGenerator } from '../utils/idGenerator';
import { FortuneSession } from '../entities/FortuneSession';
import { PrismaFortuneSessionRepository } from '../repositories/impl/PrismaFortuneSessionRepository';
import { IFortuneSessionRepository } from '../repositories/IFortuneSessionRepository';
import { IHongsiCreditRepository } from '../repositories/IHongsiCreditRepository';
import { FortuneCategory, SessionMode, FortuneProductType } from '../types/fortune';
import { FortuneProductService } from '../services/FortuneProductService';
import { DailyFortuneSessionService } from '../services/DailyFortuneSessionService';
import { PaymentService } from '../services/PaymentService';
import { DocumentFortuneUseCase } from './DocumentFortuneUseCase';
import { CustomError } from '../middlewares/errorHandler';
import type { FortuneErrorCode } from '../types/fortune';
import {
  getAdminPaymentBypassUntil,
  isAdminRole,
} from '../utils/adminPaymentBypass';

/** 사진이 전송되지 않는 새 문서만 대상으로 한다. 기존 결제의 세션 재조회는 허용한다. */
function requireHandObservation(session: FortuneSession) {
  if (session.category !== FortuneCategory.HAND) return;
  const text = (session.userInput || '').split('\n')[0]?.replace(/^손금 관찰:\s*/, '') ?? '';
  if (text.replace(/\s/g, '').length < 5 ||
    !/(선(?!생)|줄|손바닥|손가락|손목|엄지|검지|중지|약지|새끼)/.test(text) ||
    !/(길(?!이|일)|길이.{0,5}\d|긴\s*선|짧|깊|얕|진하|진해|흐리|흐려|굵|가늘|얇|휘|굽|구부|갈라|갈래|끊|이어|위쪽|아래|쪽|중앙|가운데|겹|교차|여러|두\s*개|두\s*줄|일자|직선|곡선|선명|희미|잘 안 보|손목에서|부터.{1,12}까지)/.test(text)) {
    throw new CustomError('손바닥에 보이는 선의 위치나 모양을 적어 주세요. 예) 감정선이 길고 위로 휘어져요.', 400, 'INVALID_REQUEST');
  }
}

export interface CreateSessionParams {
  userId: string;
  category: FortuneCategory;
  formType?: string;         // ASK, DAILY, TRADITIONAL
  mode: SessionMode;
  userInput: string;
  userData?: Record<string, any>; // 구조화된 운세 데이터 (이름, 생년월일, 성별 등)
  paymentId?: string;        // 우리 DB의 Payment.id
  portOnePaymentId?: string; // PortOne에서 반환한 paymentId (로컬: 콜백에서 전달, 실운영: 웹훅에서 저장)
  useFreeHongsi?: boolean;   // 무료 홍시 사용 여부 (채팅형만)
  /** Internal document handoff only; does not grant or extend chat access. */
  forceNewSession?: boolean;
}

export class CreateFortuneSessionUseCase {
  constructor(
    private readonly sessionRepository: IFortuneSessionRepository,
    private readonly hongsiCreditRepository: IHongsiCreditRepository,
    private readonly prisma: PrismaClient,
    private readonly productService: FortuneProductService,
    private readonly paymentService: PaymentService,
    private readonly documentUseCase: DocumentFortuneUseCase, // 문서 생성 UseCase 추가
  ) {}

  private async ensureCompletedPayment(params: {
    paymentId: string;
    userId: string;
    portOnePaymentId?: string;
  }): Promise<void> {
    const { paymentId, userId, portOnePaymentId } = params;

    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: { order: true },
    });

    if (!payment) {
      throw new Error('유효한 결제 정보가 없습니다.');
    }

    if (payment.order.userId !== userId) {
      throw new Error('결제 정보가 일치하지 않습니다.');
    }

    if (payment.status === 'PENDING') {
      if (!portOnePaymentId) {
        throw new Error('PortOne 결제 ID가 필요합니다. 결제를 완료해주세요.');
      }

      console.log(`[세션 생성] 결제 상태 단건 확인 시작: paymentId=${paymentId}, portOnePaymentId=${portOnePaymentId}`);
      const verifyResult = await this.paymentService.verifyAndUpdatePaymentStatus(paymentId, portOnePaymentId);

      if (!verifyResult.success || verifyResult.status !== 'COMPLETED') {
        console.warn(`[세션 생성] 결제 완료 미확정: paymentId=${paymentId}, status=${verifyResult.status}`);
        throw new Error(
          '결제가 아직 완료되지 않았습니다. 잠시 후 다시 시도해주세요. (프론트엔드에서 폴링 권장)',
        );
      }
    } else if (payment.status !== 'COMPLETED') {
      throw new Error('결제가 완료되지 않았거나 취소되었습니다.');
    }

    const updatedPayment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: { order: true },
    });

    if (!updatedPayment || updatedPayment.status !== 'COMPLETED') {
      throw new Error('결제 상태 확인에 실패했습니다.');
    }

    console.log(`[세션 생성] 결제 상태 확인 완료: ${paymentId} -> COMPLETED`);
  }

  /** Reserve one document generation per paid order, including concurrent retries. */
  private async reserveDocumentSession(paymentId: string, session: FortuneSession): Promise<{
    session: FortuneSession; created: boolean;
  }> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${paymentId} FOR UPDATE`;
      const payment = await tx.payment.findUnique({
        where: { id: paymentId }, include: { order: true },
      });
      const metadata = (payment?.order.metadata as Record<string, unknown>) || {};
      if (!payment || payment.status !== 'COMPLETED' || payment.order.status !== 'PAID' ||
          payment.order.userId !== session.userId ||
          metadata.productType !== FortuneProductType.DOCUMENT_REPORT ||
          metadata.category !== session.category) {
        throw new Error('구매한 문서 상품과 요청 정보가 일치하지 않습니다.');
      }
      // Reuse the repository mapping, but bind its queries to this transaction.
      const repository = new PrismaFortuneSessionRepository(tx as PrismaClient);
      const detail = await tx.paymentDetail.findFirst({ where: { paymentId } });
      const existingId = detail?.sessionId || metadata.sessionId;
      if (existingId || detail || metadata.documentId) {
        const existing = typeof existingId === 'string' ? await repository.findById(existingId) : null;
        if (!existing || existing.userId !== session.userId || existing.category !== session.category || existing.mode !== SessionMode.DOCUMENT) {
          throw new Error('이미 사용한 결제입니다. 기존 결과를 확인해주세요.');
        }
        // PENDING, COMPLETED and FAILED are all retries of the same purchase.
        return { session: existing, created: false };
      }
      requireHandObservation(session);
      const created = await repository.create(session);
      await tx.paymentDetail.create({ data: {
        paymentId, sessionId: created.id, sessionType: 'DOCUMENT', category: session.category,
        result: { generationStatus: 'PENDING', updatedAt: new Date().toISOString() },
      } });
      await tx.order.update({ where: { id: payment.orderId }, data: {
        metadata: { ...metadata, sessionId: created.id } as any,
      } });
      return { session: created, created: true };
    });
  }

  private async markDocumentGenerationFailure(params: {
    paymentId: string;
    sessionId: string;
    error: unknown;
  }): Promise<void> {
    const { paymentId, sessionId, error } = params;
    const errorLike = error as {
      code?: string;
      status?: number;
      message?: string;
      cause?: {
        code?: string;
        status?: number;
        message?: string;
      };
    };

    const rawErrorCode =
      errorLike.code || errorLike.cause?.code;
    const errorCode =
      rawErrorCode === 'insufficient_quota'
        ? 'AI_QUOTA_EXCEEDED'
        : rawErrorCode ||
          (errorLike.status === 429 || errorLike.cause?.status === 429
            ? 'AI_QUOTA_EXCEEDED'
            : 'AI_GENERATION_FAILED');
    const errorMessage =
      errorLike.message ||
      errorLike.cause?.message ||
      '운세 리포트 생성에 실패했습니다.';

    const paymentDetail = await this.prisma.paymentDetail.findFirst({
      where: {
        paymentId,
        sessionId,
      },
      select: { id: true },
    });

    if (!paymentDetail) {
      return;
    }

    await this.prisma.paymentDetail.update({
      where: { id: paymentDetail.id },
      data: {
        result: {
          generationStatus: 'FAILED',
          errorCode,
          errorMessage,
          updatedAt: new Date().toISOString(),
        },
      },
    });
  }

  private async generateDocumentInBackground(params: {
    paymentId: string;
    sessionId: string;
    userId: string;
    category: FortuneCategory;
    userInput: string;
    userData?: Record<string, any>;
  }): Promise<void> {
    const { paymentId, sessionId, userId, category, userInput, userData } = params;

    let generatedDocumentId: string | undefined;
    try {
      const generated = await this.documentUseCase.execute(userId, category, userInput, userData);
      generatedDocumentId = generated.documentId;
      if (!generatedDocumentId) throw new Error('운세 리포트 생성에 실패했습니다.');
      const documentId = generatedDocumentId;
      await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM payments WHERE id = ${paymentId} FOR UPDATE`;
        const payment = await tx.payment.findUnique({ where: { id: paymentId }, include: { order: true } });
        const detail = await tx.paymentDetail.findFirst({ where: { paymentId, sessionId } });
        if (!payment || !detail) throw new Error('문서 결제 연결을 찾을 수 없습니다.');
        await tx.order.update({ where: { id: payment.orderId }, data: {
          metadata: { ...((payment.order.metadata as any) || {}), documentId, sessionId },
        } });
        await tx.paymentDetail.update({ where: { id: detail.id }, data: {
          documentId, result: { generationStatus: 'COMPLETED', updatedAt: new Date().toISOString() },
        } });
      });
    } catch (error) {
      console.error(`[세션 생성] 문서 생성 또는 연결 실패: sessionId=${sessionId}`, error);
      // A saved document with a failed link must be reconciled, never generated and charged again.
      if (!generatedDocumentId) {
        try { await this.markDocumentGenerationFailure({ paymentId, sessionId, error }); }
        catch (storageError) { console.error('문서 실패 상태 저장 오류:', storageError); }
      }
    }
  }

  private async getUserEntitlement(userId: string): Promise<{
    chatUsableUntil: Date | null;
    isAdmin: boolean;
  }> {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { chatUsableUntil: true, role: true },
    });
    return {
      chatUsableUntil: u?.chatUsableUntil ?? null,
      isAdmin: isAdminRole(u?.role),
    };
  }

  /** Check account entitlement before attaching a document, without changing saved history. */
  async assertChatAccess(userId: string): Promise<void> {
    const entitlement = await this.getUserEntitlement(userId);
    if (!entitlement.isAdmin) this.assertChatAccessOrThrow(entitlement.chatUsableUntil);
  }

  private assertChatAccessOrThrow(chatUsableUntil: Date | null): Date {
    const now = new Date();
    if (!chatUsableUntil || chatUsableUntil.getTime() <= now.getTime()) {
      const p = this.productService.getChatEntitlementProduct(1);
      throw new CustomError(
        `채팅 이용 가능 시간이 없습니다. 1일 이용권은 ${p.finalAmount.toLocaleString()}원부터 구매할 수 있습니다.`,
        400,
        'CHAT_ACCOUNT_TIME_EXHAUSTED' as FortuneErrorCode,
        {
          requiresPayment: true,
          suggestedPass: {
            productType: FortuneProductType.CHAT_SESSION,
            productId: p.productId,
            chatEntitlementDays: 1,
            finalAmountWon: p.finalAmount,
          },
        },
      );
    }
    return chatUsableUntil;
  }

  private buildChatSession(
    userId: string,
    category: FortuneCategory,
    mode: SessionMode,
    until: Date,
    formType: any,
    userInput: string,
    userData?: Record<string, any>,
  ): FortuneSession {
    const sessionId = IdGenerator.generateFortuneSessionId();
    const seconds = Math.max(60, Math.floor((until.getTime() - Date.now()) / 1000));
    return FortuneSession.create(
      sessionId,
      userId,
      category,
      mode,
      seconds,
      formType,
      userInput,
      userData,
    );
  }

  async execute(params: CreateSessionParams): Promise<FortuneSession> {
    const { userId, category, formType, mode, userInput, userData, paymentId, portOnePaymentId, useFreeHongsi } = params;
    if (category === FortuneCategory.DAILY && mode === SessionMode.DOCUMENT) {
      if (formType !== 'DAILY' || paymentId || portOnePaymentId || useFreeHongsi) {
        throw new CustomError('무료 오늘의 운세는 DAILY 문서 요청만 가능하며 결제와 함께 사용할 수 없습니다.', 400, 'INVALID_REQUEST');
      }
      return new DailyFortuneSessionService(this.prisma, this.documentUseCase).execute(userId, userData);
    }
    let userEntitlement = await this.getUserEntitlement(userId);

    // 문서형은 무조건 결제 필수
    if (mode === SessionMode.DOCUMENT) {
      if (!paymentId && !userEntitlement.isAdmin) {
        const product = this.productService.getProduct(
          FortuneProductType.DOCUMENT_REPORT,
          category,
        );
        throw new Error(
          `문서형 리포트는 결제가 필수입니다. (${product.finalAmount.toLocaleString()}원)`,
        );
      }

      if (paymentId) {
        await this.ensureCompletedPayment({ paymentId, userId, portOnePaymentId });
      }

      // 결제된 문서형 세션 생성 (시간 제한 없음, 문서 생성 후 종료)
      const sessionId = IdGenerator.generateFortuneSessionId();
      const session = FortuneSession.create(
        sessionId,
        userId,
        category,
        mode,
        0, // 문서형은 시간 개념 없음
        formType as any,
        userInput,
        userData,
      );

      session.validate();
      if (!paymentId) requireHandObservation(session);
      const reservation = paymentId
        ? await this.reserveDocumentSession(paymentId, session)
        : { session: await this.sessionRepository.create(session), created: true };
      const createdSession = reservation.session;
      if (!reservation.created) return createdSession;

      // 체감 속도를 위해 문서 생성은 백그라운드에서 수행한다.
      if (paymentId) {
        void this.generateDocumentInBackground({
          paymentId,
          sessionId: createdSession.id,
          userId,
          category,
          userInput,
          userData,
        });
      } else if (userEntitlement.isAdmin) {
        console.log(`[세션 생성] 관리자 문서 결제 우회: sessionId=${createdSession.id}, userId=${userId}`);
        const generated = await this.documentUseCase.execute(userId, category, userInput, userData);
        if (!generated.documentId) throw new Error('관리자 문서 생성에 실패했습니다.');
        await this.prisma.fortuneSession.update({ where: { id: createdSession.id }, data: {
          userData: { ...(userData || {}), adminDocumentId: generated.documentId },
        } });
      }

      return createdSession;
    }

    // 채팅형: 계정 User.chatUsableUntil 기준 (결제 완료 시 PaymentService에서 이용권 연장)
    if (mode === SessionMode.CHAT) {
      if (paymentId) {
        await this.ensureCompletedPayment({ paymentId, userId, portOnePaymentId });
        const payment = await this.prisma.payment.findUnique({ where: { id: paymentId }, include: { order: true } });
        const meta = (payment?.order.metadata as Record<string, unknown>) || {};
        if (!payment || payment.order.userId !== userId || payment.order.status !== 'PAID' ||
            meta.productType !== FortuneProductType.CHAT_SESSION || ![1, 7, 30].includes(meta.chatEntitlementDays as number)) {
          throw new Error('채팅 이용권 결제 정보가 일치하지 않습니다.');
        }
        // Confirmation may have extended the account since the first read.
        userEntitlement = await this.getUserEntitlement(userId);
        if (!userEntitlement.isAdmin) this.assertChatAccessOrThrow(userEntitlement.chatUsableUntil);
      }
      if (!userEntitlement.isAdmin) this.assertChatAccessOrThrow(userEntitlement.chatUsableUntil);
      const existingSession = params.forceNewSession ? null : await this.sessionRepository.findActiveByUserIdAndCategory(
        userId,
        category,
        SessionMode.CHAT,
      );

      if (existingSession && existingSession.isActive) {
        return existingSession;
      }

      let sessionToCreate: FortuneSession | null = null;

      if (paymentId) {
        const until = userEntitlement.isAdmin
          ? getAdminPaymentBypassUntil()
          : this.assertChatAccessOrThrow(userEntitlement.chatUsableUntil);
        sessionToCreate = this.buildChatSession(
          userId,
          category,
          mode,
          until,
          formType as any,
          userInput,
          userData,
        );
      } else if (useFreeHongsi) {
        const isFreeCategory = formType === 'ASK' || formType === 'DAILY';

        if (!isFreeCategory) {
          const isFreeUsed = await this.hongsiCreditRepository.isFreeHongsiUsedToday(userId);
          if (isFreeUsed) {
            throw new Error('오늘 무료 홍시를 이미 사용했습니다.');
          }
          await this.hongsiCreditRepository.useFreeHongsi(userId);
        }

        const until = userEntitlement.isAdmin
          ? getAdminPaymentBypassUntil()
          : this.assertChatAccessOrThrow(userEntitlement.chatUsableUntil);
        sessionToCreate = this.buildChatSession(
          userId,
          category,
          mode,
          until,
          formType as any,
          userInput,
          userData,
        );
      } else {
        const until = userEntitlement.isAdmin
          ? getAdminPaymentBypassUntil()
          : this.assertChatAccessOrThrow(userEntitlement.chatUsableUntil);
        sessionToCreate = this.buildChatSession(
          userId,
          category,
          mode,
          until,
          formType as any,
          userInput,
          userData,
        );
      }

      if (!sessionToCreate) {
        throw new Error('세션을 생성할 수 없습니다.');
      }
      sessionToCreate.validate();
      return await this.sessionRepository.create(sessionToCreate);
    }
    throw new Error('유효하지 않은 세션 모드입니다.');
  }
}
