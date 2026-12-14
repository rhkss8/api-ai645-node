import { classifyPaymentHistory } from '../utils/paymentHistoryClassification';
import { canRecheckPayment, canStartPaidDocument } from '../utils/paymentRecovery';
/**
 * 운세 결제 내역 조회 UseCase
 * 사용자의 운세 관련 결제 내역을 조회합니다.
 */
import { PrismaClient, OrderStatus, PaymentStatus } from '@prisma/client';
import { FortuneCategory, SessionMode, FormType } from '../types/fortune';
import { ResultTokenService } from '../services/ResultTokenService';

/**
 * 결제 방법을 한글 표시명으로 변환
 */
export function getPayMethodDisplay(payMethod?: string | null): string {
  if (!payMethod) return '카드결제';
  
  const methodMap: Record<string, string> = {
    'card': '카드결제',
    'kakao': '카카오페이',
    'toss': '토스페이',
    'naver': '네이버페이',
    'phone': '휴대폰결제',
    'trans': '계좌이체',
    'vbank': '가상계좌',
  };
  
  return methodMap[payMethod.toLowerCase()] || payMethod;
}

export function getDisplayPaymentStatus(params: {
  orderStatus?: OrderStatus | null;
  paymentStatus?: PaymentStatus | null;
}): string {
  const { orderStatus, paymentStatus } = params;

  if (paymentStatus === PaymentStatus.FAILED) {
    return 'FAILED';
  }

  if (paymentStatus === PaymentStatus.CANCELLED) {
    return 'CANCELLED';
  }

  if (paymentStatus === PaymentStatus.REFUNDED) {
    return 'REFUNDED';
  }

  if (paymentStatus === PaymentStatus.COMPLETED) {
    return 'PAID';
  }

  if (paymentStatus === PaymentStatus.PENDING) {
    return 'PENDING';
  }

  return orderStatus || 'UNKNOWN';
}

export interface PaymentHistoryItem {
  id: string; // Order.id
  merchantUid: string;
  orderName: string;
  amount: number;
  status: string;
  payment?: {
    id: string;
    canRecheck: boolean;
    status: PaymentStatus;
    payMethod?: string; // 원본 결제 방법 (card, kakao, toss 등)
    payMethodDisplay?: string; // 한글 표시명 (카드결제, 카카오페이, 토스페이 등)
    easyPayProvider?: string | null; // 간편결제 제공자 (kakaopay, tosspay, naverpay 등)
    paidAt?: Date | null;
  };
  metadata?: {
    sessionId?: string;
    category?: FortuneCategory;
    formType?: FormType;
    mode?: SessionMode;
    productId?: string;
    productType?: string;
    duration?: number;
  };
  session?: {
    id: string;
    category: FortuneCategory;
    formType: FormType | null;
    mode: SessionMode;
    remainingTime: number;
    isActive: boolean;
    expiresAt: Date;
    userInput?: string | null;
  };
  result?: {
    hasDocument: boolean;
    documentId?: string | null;
    resultToken?: string | null;
    canStartDocument: boolean;
    canRegenerate: boolean; // 문서 재생성 가능 여부
  };
  createdAt: Date;
}

export interface GetPaymentsParams {
  userId: string;
  page?: number;
  limit?: number;
  status?: OrderStatus;
  category?: FortuneCategory;
  mode?: SessionMode;
}

export interface GetPaymentsResult {
  items: PaymentHistoryItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export class GetFortunePaymentsUseCase {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly resultTokenService: ResultTokenService,
  ) {}

  async execute(params: GetPaymentsParams): Promise<GetPaymentsResult> {
    const { userId, page = 1, limit = 20, status, category, mode } = params;

    // 운세 관련 주문만 조회
    // 1. PaymentDetail이 있는 주문 (운세 결제) - PaymentDetail을 통해 확인
    // 2. metadata에 category가 있는 주문
    
    // 먼저 운세 관련 PaymentDetail의 paymentId 목록 조회 (중복 제거)
    const paymentDetails = await this.prisma.paymentDetail.findMany({
      select: {
        paymentId: true,
      },
    });
    const paymentIds = [...new Set(paymentDetails.map((pd) => pd.paymentId))];

    // 운세 관련 주문 필터링
    const where: any = {
      userId,
      amount: {
        gt: 0,
      },
      OR: [
        // PaymentDetail이 있는 주문 (paymentId로 Payment를 찾고, 그 Payment의 orderId로 Order 필터링)
        ...(paymentIds.length > 0
          ? [
              {
                payment: {
                  id: {
                    in: paymentIds,
                  },
                },
              },
            ]
          : []),
        // metadata에 category가 있는 주문
        {
          metadata: {
            not: null,
          },
        },
      ],
    };

    // 상태 필터
    if (status) {
      if (status === 'FAILED') {
        where.payment = {
          ...(where.payment || {}),
          status: PaymentStatus.FAILED,
        };
      } else if (status === 'PENDING') {
        where.payment = {
          ...(where.payment || {}),
          status: PaymentStatus.PENDING,
        };
      } else {
        where.status = status;
      }
    }

    if (category || mode) {
      // Classify only lightweight records. Documents/tokens are loaded for the final page below.
      const candidates = await this.prisma.order.findMany({
        where,
        select: { id: true, metadata: true, payment: { select: { id: true } } },
      });
      const sessionIds = [...new Set(candidates.map((order) => (order.metadata as any)?.sessionId)
        .filter((id): id is string => typeof id === 'string' && id.length > 0))];
      const candidatePaymentIds = candidates.flatMap((order) => order.payment ? [order.payment.id] : []);
      const [sessions, details] = await Promise.all([
        sessionIds.length ? this.prisma.fortuneSession.findMany({
          where: { id: { in: sessionIds } }, select: { id: true, category: true, mode: true },
        }) : [],
        candidatePaymentIds.length ? this.prisma.paymentDetail.findMany({
          where: { paymentId: { in: candidatePaymentIds } },
          select: { paymentId: true, session: { select: { category: true, mode: true } } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }) : [],
      ]);
      const sessionsById = new Map(sessions.map((session) => [session.id, session]));
      const detailSessions = new Map<string, (typeof details)[number]['session']>();
      for (const detail of details) {
        if (!detailSessions.has(detail.paymentId)) detailSessions.set(detail.paymentId, detail.session);
      }
      where.id = { in: candidates.filter((order) => {
        const metadata = order.metadata as any;
        const session = sessionsById.get(metadata?.sessionId) ||
          (order.payment ? detailSessions.get(order.payment.id) : undefined);
        const classification = classifyPaymentHistory(metadata, session);
        return (!category || classification.category === category) && (!mode || classification.mode === mode);
      }).map((order) => order.id) };
    }

    // 전체 개수 조회
    const total = await this.prisma.order.count({ where });

    // 주문 목록 조회 (결제 정보 포함)
    const orders = await this.prisma.order.findMany({
      where,
      include: {
        payment: true,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    });

    // 각 주문에 대해 세션 정보 및 결과 상태 조회
    const items: PaymentHistoryItem[] = await Promise.all(
      orders.map(async (order) => {
        const metadata = order.metadata as any;
        const sessionId = metadata?.sessionId;

        // 세션 정보 조회
        let session: any = null;
        if (sessionId) {
          session = await this.prisma.fortuneSession.findUnique({
            where: { id: sessionId },
            select: {
              id: true,
              category: true,
              formType: true,
              mode: true,
              remainingTime: true,
              isActive: true,
              expiresAt: true,
              userInput: true,
            },
          });
        }

        // PaymentDetail 조회 (세션 정보가 없을 경우 또는 documentId 확인용)
        let paymentDetail: any = null;
        if (order.payment) {
          paymentDetail = await this.prisma.paymentDetail.findFirst({
            where: { paymentId: order.payment.id },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            include: {
              session: {
                select: {
                  id: true,
                  category: true,
                  formType: true,
                  mode: true,
                  remainingTime: true,
                  isActive: true,
                  expiresAt: true,
                  userInput: true,
                },
              },
            },
          });

          if (paymentDetail?.session && !session) {
            session = paymentDetail.session;
          }
        }

        const classification = classifyPaymentHistory(metadata, session);

        // 결과 상태 확인
        let hasDocument = false;
        let documentId: string | null = null;
        let resultToken: string | null = null;
        let canRegenerate = false;

        if (session) {
          // resultToken 생성
          resultToken = this.resultTokenService.sign({
            sessionId: session.id,
            userId,
            category: session.category,
            formType: (session.formType || 'TRADITIONAL') as FormType,
            mode: session.mode,
          });

          // 문서형인 경우 문서 존재 여부 확인
          if (session.mode === 'DOCUMENT') {
            // 1차 source of truth: PaymentDetail.documentId
            if (!hasDocument && paymentDetail?.documentId) {
              const document = await this.prisma.documentResult.findUnique({
                where: { id: paymentDetail.documentId },
                select: { id: true },
              });
              if (document) {
                hasDocument = true;
                documentId = document.id;
                console.log(`[결제 내역] PaymentDetail에서 문서 찾음: orderId=${order.id}, documentId=${documentId}`);
              }
            }

            // 보조 fallback: Order.metadata.documentId
            if (!hasDocument && metadata?.documentId) {
              const document = await this.prisma.documentResult.findUnique({
                where: { id: metadata.documentId },
                select: { id: true },
              });
              if (document) {
                hasDocument = true;
                documentId = document.id;
                console.log(`[결제 내역] Order metadata에서 문서 찾음: orderId=${order.id}, documentId=${documentId}`);
              }
            }

            if (!hasDocument) {
              // linked document가 없고 결제가 완료되었으면 재생성 가능
              canRegenerate =
                order.status === 'PAID' &&
                order.payment?.status === 'COMPLETED' &&
                !!paymentDetail &&
                !paymentDetail.documentId && !metadata?.documentId &&
                !['PENDING', 'COMPLETED'].includes((paymentDetail.result as any)?.generationStatus);
            }
          }
        } else {
          // 세션이 없어도 문서 확인 (Order metadata 또는 PaymentDetail 사용)
          // 1차 source of truth: PaymentDetail.documentId
          if (!hasDocument && paymentDetail?.documentId) {
            const document = await this.prisma.documentResult.findUnique({
              where: { id: paymentDetail.documentId },
              select: { id: true },
            });
            if (document) {
              hasDocument = true;
              documentId = document.id;
              console.log(`[결제 내역] 세션 없음 - PaymentDetail에서 문서 찾음: orderId=${order.id}, documentId=${documentId}`);
            }
          }

          // 보조 fallback: Order.metadata.documentId
          if (!hasDocument && metadata?.documentId) {
            const document = await this.prisma.documentResult.findUnique({
              where: { id: metadata.documentId },
              select: { id: true },
            });
            if (document) {
              hasDocument = true;
              documentId = document.id;
              console.log(`[결제 내역] 세션 없음 - Order metadata에서 문서 찾음: orderId=${order.id}, documentId=${documentId}`);
            }
          }
        }

        const displayStatus = getDisplayPaymentStatus({
          orderStatus: order.status,
          paymentStatus: order.payment?.status,
        });

        return {
          id: order.id,
          merchantUid: order.merchantUid,
          orderName: order.orderName,
          amount: order.amount,
          status: displayStatus,
          payment: order.payment
            ? {
                id: order.payment.id,
                canRecheck: canRecheckPayment({ ...order.payment, order }),
                status: order.payment.status,
                payMethod: order.payment.payMethod, // 원본 값 (card, kakao, toss 등)
                payMethodDisplay: getPayMethodDisplay(order.payment.payMethod), // 한글 표시명
                easyPayProvider: order.payment.easyPayProvider, // 간편결제 제공자
                paidAt: order.payment.paidAt,
              }
            : undefined,
          metadata: {
            sessionId: session?.id || metadata?.sessionId,
            category: classification.category,
            formType: session?.formType || metadata?.formType,
            mode: classification.mode,
            productId: metadata?.productId,
            productType: metadata?.productType,
            duration: metadata?.duration,
          },
          session: session
            ? {
                id: session.id,
                category: session.category,
                formType: session.formType,
                mode: session.mode,
                remainingTime: session.remainingTime,
                isActive: session.isActive,
                expiresAt: session.expiresAt,
                userInput: session.userInput,
              }
            : undefined,
          result: {
            hasDocument,
            documentId,
            resultToken,
            canRegenerate,
            canStartDocument: canStartPaidDocument({ order, payment: order.payment, session, paymentDetail, hasDocument }),
          },
          createdAt: order.createdAt,
        };
      }),
    );

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }
}
