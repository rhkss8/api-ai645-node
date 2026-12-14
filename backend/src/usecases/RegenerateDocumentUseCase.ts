/**
 * 문서 재생성 UseCase
 * 기존 세션의 정보를 기반으로 문서를 재생성합니다.
 */
import { PrismaClient } from '@prisma/client';
import { DocumentFortuneUseCase } from './DocumentFortuneUseCase';
import { ResultTokenService } from '../services/ResultTokenService';
import { CustomError } from '../middlewares/errorHandler';
import { FortuneCategory, FormType, SessionMode } from '../types/fortune';

export interface RegenerateDocumentResult {
  resultToken: string;
  documentId: string;
  title: string;
  summary: string;
}

export class RegenerateDocumentUseCase {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly documentUseCase: DocumentFortuneUseCase,
    private readonly resultTokenService: ResultTokenService,
  ) {}

  async execute(
    userId: string,
    sessionId: string,
  ): Promise<RegenerateDocumentResult> {
    // 세션 조회
    const session = await this.prisma.fortuneSession.findFirst({
      where: {
        id: sessionId,
        userId, // 본인 세션만
        mode: SessionMode.DOCUMENT, // 문서형만
      },
    });

    if (!session) {
      throw new Error('세션을 찾을 수 없거나 문서형 세션이 아닙니다.');
    }

    const reservation = await this.prisma.$transaction(async (tx) => {
      const initialDetail = await tx.paymentDetail.findFirst({ where: { sessionId } });
      if (!initialDetail) throw new Error('결제 정보를 찾을 수 없습니다.');
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${initialDetail.paymentId} FOR UPDATE`;
      const detail = await tx.paymentDetail.findUnique({ where: { id: initialDetail.id } });
      const payment = await tx.payment.findUnique({ where: { id: initialDetail.paymentId }, include: { order: true } });
      const metadata = (payment?.order.metadata as Record<string, unknown>) || {};
      if (!detail || !payment || payment.status !== 'COMPLETED' || payment.order.status !== 'PAID' ||
          payment.order.userId !== userId || metadata.productType !== 'DOCUMENT_REPORT' ||
          metadata.category !== session.category || detail.sessionId !== session.id) {
        throw new Error('구매한 문서 상품과 세션이 일치하지 않습니다.');
      }
      const documentId = detail.documentId || metadata.documentId;
      if (typeof documentId === 'string') {
        const document = await tx.documentResult.findUnique({ where: { id: documentId } });
        if (!document || document.userId !== userId || document.category !== session.category) {
          throw new Error('기존 문서를 확인할 수 없습니다. 고객 지원에 문의해주세요.');
        }
        return { payment, detail, document };
      }
      const result = (detail.result as Record<string, unknown>) || {};
      if (result.generationStatus === 'PENDING' || result.generationStatus === 'COMPLETED') {
        throw new CustomError('문서 생성 중입니다. 잠시 후 결과를 확인해주세요.', 409, 'INVALID_REQUEST');
      }
      if (!session.userInput) throw new Error('세션에 사용자 입력 정보가 없습니다.');
      await tx.paymentDetail.update({ where: { id: detail.id }, data: {
        result: { generationStatus: 'PENDING', updatedAt: new Date().toISOString() },
      } });
      return { payment, detail, document: null };
    });

    let document = reservation.document;
    if (!document) {
      let documentId: string | undefined;
      try {
        const generated = await this.documentUseCase.execute(
          userId, session.category as FortuneCategory, session.userInput!,
          session.userData as Record<string, any> | undefined,
        );
        documentId = generated.documentId;
        if (!documentId) throw new Error('문서 생성에 실패했습니다.');
      } catch (error) {
        await this.prisma.paymentDetail.update({ where: { id: reservation.detail.id }, data: {
          result: { generationStatus: 'FAILED', errorCode: 'AI_GENERATION_FAILED', updatedAt: new Date().toISOString() },
        } });
        throw error;
      }
      document = await this.prisma.documentResult.findUnique({ where: { id: documentId } });
      if (!document) throw new Error('생성된 문서를 확인할 수 없습니다.');
      // Persistence failure leaves the claim pending: never buy another AI generation blindly.
      await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM payments WHERE id = ${reservation.payment.id} FOR UPDATE`;
        const order = await tx.order.findUnique({ where: { id: reservation.payment.orderId } });
        await tx.paymentDetail.update({ where: { id: reservation.detail.id }, data: {
          documentId, result: { generationStatus: 'COMPLETED', updatedAt: new Date().toISOString() },
        } });
        await tx.order.update({ where: { id: reservation.payment.orderId }, data: {
          metadata: { ...((order?.metadata as any) || {}), documentId, sessionId },
        } });
      });
    }
    let summary = '';
    try { summary = JSON.parse(document.content).summary || ''; } catch { /* Legacy plain text has no summary. */ }

    // resultToken 생성
    const resultToken = this.resultTokenService.sign({
      sessionId: session.id,
      userId,
      category: session.category as FortuneCategory,
      formType: (session.formType || 'TRADITIONAL') as FormType,
      mode: SessionMode.DOCUMENT,
    });

    return {
      resultToken,
      documentId: document.id,
      title: document.title,
      summary,
    };
  }
}
