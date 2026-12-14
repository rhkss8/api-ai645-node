import { canRecheckPayment } from '../utils/paymentRecovery';
import { PrismaClient, PaymentStatus, SubscriptionType, OrderStatus } from '@prisma/client';
import { IdGenerator } from '../utils/idGenerator';
import { PortOneService, PortOneV2PaymentResponse } from './PortOneService';
import { applyUserChatExtensionFromOrderTx } from '../utils/userChatEntitlement';

const prisma = new PrismaClient();
const portOneService = new PortOneService();

export interface CreatePaymentData {
  userId: string;
  amount: number;
  subscriptionType: SubscriptionType;
  paymentMethod: string;
  easyPayProvider?: string; // 간편결제 제공자 (kakaopay, tosspay, naverpay 등)
  description?: string;
  metadata?: any;
  merchantUidPrefix?: string;
  orderName?: string;
  currency?: string;
}

export interface PaymentResult {
  success: boolean;
  paymentId?: string;
  orderId?: string;
  merchantUid?: string;
  error?: string;
  subscriptionId?: string;
}

export class PaymentService {
  /**
   * 결제 생성
   */
  async createPayment(data: CreatePaymentData): Promise<PaymentResult> {
    try {
      // 주문 생성 (결제 준비 시점에 하나의 주문만 생성되도록 보장)
      const merchantUid = IdGenerator.generateReference(data.merchantUidPrefix || 'ORDER');
      const order = await prisma.order.create({
        data: {
          userId: data.userId,
          merchantUid,
          amount: data.amount,
          currency: data.currency || 'KRW',
          status: OrderStatus.PENDING,
          description: data.description,
          metadata: data.metadata,
          orderName: data.orderName || data.description || '포포춘 운세 결제',
        },
      });

      // 결제 생성
      console.log(`[PaymentService] 결제 생성: paymentMethod=${data.paymentMethod}, easyPayProvider=${data.easyPayProvider}`);
      const payment = await prisma.payment.create({
        data: {
          orderId: order.id,
          impUid: IdGenerator.generateReference('IMP'),
          pgProvider: 'portone',
          payMethod: data.paymentMethod || 'card', // 기본값 'card'
          easyPayProvider: data.easyPayProvider || null, // 간편결제 제공자 저장
          amount: data.amount,
          currency: data.currency || 'KRW',
          status: PaymentStatus.PENDING,
        },
      });
      console.log(`[PaymentService] 결제 생성 완료: paymentId=${payment.id}, payMethod=${payment.payMethod}, easyPayProvider=${payment.easyPayProvider}`);

      return {
        success: true,
        paymentId: payment.id,
        orderId: order.id,
        merchantUid: order.merchantUid,
      };
    } catch (error) {
      console.error('결제 생성 오류:', error);
      return {
        success: false,
        error: '결제 생성에 실패했습니다.',
      };
    }
  }

  /**
   * 결제 완료 처리
   */
  async completePayment(paymentId: string, externalPaymentId?: string): Promise<PaymentResult> {
    try {
      // 결제 정보 조회
      const payment = await prisma.payment.findUnique({
        where: { id: paymentId },
        include: { order: { include: { user: true } } },
      });

      if (!payment) {
        return {
          success: false,
          error: '결제 정보를 찾을 수 없습니다.',
        };
      }

      if (payment.status !== PaymentStatus.PENDING) {
        return {
          success: false,
          error: '이미 처리된 결제입니다.',
        };
      }

      // 트랜잭션으로 결제 완료 및 구독 생성
      const result = await prisma.$transaction(async (tx: any) => {
        // 결제 상태 업데이트
        const updatedPayment = await tx.payment.update({
          where: { id: paymentId },
          data: {
            status: PaymentStatus.COMPLETED,
            externalPaymentId,
            updatedAt: new Date(),
          },
        });

        // 기존 활성 구독 비활성화
        await tx.subscription.updateMany({
          where: {
            userId: payment.order?.user?.id || '',
            status: 'active',
          },
          data: {
            status: 'cancelled',
            updatedAt: new Date(),
          },
        });

        // 새 구독 생성 (기본 30일)
        const endDate = new Date();
        endDate.setDate(endDate.getDate() + 30);

        const subscription = await tx.subscription.create({
          data: {
            userId: payment.order?.user?.id || '',
            type: 'MONTHLY',
            endDate,
            status: 'active',
            autoRenew: false, // 기본값
          },
        });

        return { payment: updatedPayment, subscription };
      });

      return {
        success: true,
        paymentId: result.payment.id,
        subscriptionId: result.subscription.id,
      };
    } catch (error) {
      console.error('결제 완료 처리 오류:', error);
      return {
        success: false,
        error: '결제 완료 처리에 실패했습니다.',
      };
    }
  }

  /**
   * 0원 결제 자동 완료 처리 (운세 서비스용)
   * 구독 생성 없이 Payment와 Order만 완료 처리
   */
  async completeFreePayment(paymentId: string): Promise<PaymentResult> {
    try {
      const payment = await prisma.payment.findUnique({
        where: { id: paymentId },
        include: { order: true },
      });

      if (!payment) {
        return {
          success: false,
          error: '결제 정보를 찾을 수 없습니다.',
        };
      }

      if (payment.status !== PaymentStatus.PENDING) {
        return {
          success: payment.status === PaymentStatus.COMPLETED, // 실패·취소는 성공으로 취급하지 않음
          paymentId: payment.id,
          orderId: payment.orderId,
        };
      }

      // 0원 결제만 자동 완료 처리
      if (payment.amount !== 0) {
        return {
          success: false,
          error: '0원 결제만 자동 완료할 수 있습니다.',
        };
      }

      // 트랜잭션으로 Payment와 Order 상태 업데이트
      await prisma.$transaction(async (tx: any) => {
        await tx.$queryRaw`SELECT id FROM payments WHERE id = ${paymentId} FOR UPDATE`;
        const current = await tx.payment.findUnique({ where: { id: paymentId } });
        if (!current || current.amount !== 0 || current.order.amount !== 0) throw new Error('무료 결제가 아닙니다.');
        if (current.status === PaymentStatus.COMPLETED) return;
        if (current.status !== PaymentStatus.PENDING) throw new Error('처리할 수 없는 결제 상태입니다.');

        // Payment 상태 업데이트
        await tx.payment.update({
          where: { id: paymentId },
          data: {
            status: PaymentStatus.COMPLETED,
            paidAt: new Date(),
            updatedAt: new Date(),
          },
        });

        // Order 상태 업데이트
        await tx.order.update({
          where: { id: payment.orderId },
          data: {
            status: OrderStatus.PAID,
            updatedAt: new Date(),
          },
        });

        await applyUserChatExtensionFromOrderTx(tx, payment.orderId);
      });

      console.log(`[PaymentService] 0원 결제 자동 완료: paymentId=${paymentId}`);

      return {
        success: true,
        paymentId: payment.id,
        orderId: payment.orderId,
      };
    } catch (error) {
      console.error('0원 결제 자동 완료 처리 오류:', error);
      return {
        success: false,
        error: '0원 결제 자동 완료 처리에 실패했습니다.',
      };
    }
  }

  /**
   * 사용자의 활성 구독 확인
   */
  async checkActiveSubscription(userId: string): Promise<boolean> {
    try {
      const subscription = await prisma.subscription.findFirst({
        where: {
          userId,
          status: 'active',
          endDate: {
            gt: new Date(),
          },
        },
      });

      return !!subscription;
    } catch (error) {
      console.error('구독 확인 오류:', error);
      return false;
    }
  }

  /**
   * 사용자의 구독 정보 조회
   */
  async getUserSubscription(userId: string) {
    try {
      const subscription = await prisma.subscription.findFirst({
        where: {
          userId,
          status: 'active',
        },
        include: {
          user: true,
        },
        orderBy: {
          createdAt: 'desc',
        },
      });

      return subscription;
    } catch (error) {
      console.error('구독 정보 조회 오류:', error);
      return null;
    }
  }

  /**
   * 사용자의 결제 내역 조회
   */
  async getUserPayments(userId: string, limit = 10, offset = 0) {
    try {
      const payments = await prisma.payment.findMany({
        where: { order: { userId } },
        include: {
          order: true,
        },
        orderBy: {
          createdAt: 'desc',
        },
        take: limit,
        skip: offset,
      });

      const total = await prisma.payment.count({
        where: { order: { userId } },
      });

      return {
        payments,
        total,
        hasMore: offset + limit < total,
      };
    } catch (error) {
      console.error('결제 내역 조회 오류:', error);
      return {
        payments: [],
        total: 0,
        hasMore: false,
      };
    }
  }

  /**
   * 구독 기간 계산
   */
  private getSubscriptionDuration(type: SubscriptionType): number {
    switch (type) {
      case SubscriptionType.MONTHLY:
        return 30;
      case SubscriptionType.YEARLY:
        return 365;
      case SubscriptionType.LIFETIME:
        return 36500; // 100년 (실질적으로 평생)
      default:
        return 30;
    }
  }

  /**
   * 만료된 구독 정리 (스케줄러용)
   */
  async cleanupExpiredSubscriptions(): Promise<number> {
    try {
      const result = await prisma.subscription.updateMany({
        where: {
          status: 'active',
          endDate: {
            lt: new Date(),
          },
        },
        data: {
          status: 'expired',
          updatedAt: new Date(),
        },
      });

      return result.count;
    } catch (error) {
      console.error('만료된 구독 정리 오류:', error);
      return 0;
    }
  }

  /**
   * 웹훅 기반 결제 확정 처리 (일회성 결제용)
   * @param orderId - 우리 DB의 Order.id
   * @param paymentId - PortOne에서 보낸 paymentId (impUid에 저장됨)
   * @param amount - 결제 금액
   * @param status - 결제 상태
   */
  async confirmPaymentByWebhook(params: {
    orderId: string;
    paymentId: string; // PortOne의 paymentId
    amount: number;
    status: 'PENDING' | 'PAID' | 'FAILED';
    payMethod?: string; // 결제 방법 (웹훅에서 받은 실제 결제 방법)
    easyPayProvider?: string; // 간편결제 제공자
  }): Promise<{ success: boolean }>{
    try {
      const order = await prisma.order.findUnique({
        where: { id: params.orderId }, include: { payment: true },
      });
      if (!order?.payment || params.amount !== order.amount) return { success: false };
      // Webhook payload is a notification, never payment evidence.
      return await this.verifyAndUpdatePaymentStatus(order.payment.id, params.paymentId);
    } catch (error) {
      console.error('웹훅 결제 확정 처리 오류:', error);
      return { success: false };
    }
  }

  /**
   * PortOne API로 결제 정보 조회 (웹훅에서 사용)
   */
  async getPortOnePaymentInfo(paymentId: string): Promise<PortOneV2PaymentResponse | null> {
    try {
      const payment = await portOneService.getPayment(paymentId);
      return payment;
    } catch (error) {
      console.error(`[PaymentService] PortOne 결제 정보 조회 실패: ${paymentId}`, error);
      return null;
    }
  }

  /**
   * Payment 조회 (ID로)
   */
  async getPaymentById(paymentId: string) {
    return await prisma.payment.findUnique({
      where: { id: paymentId },
      include: { order: true },
    });
  }

  /**
   * Verify provider evidence before atomically binding its ID and granting access.
   * Polling and webhooks share a payment-row lock, so retries grant access once.
   */
  async verifyAndUpdatePaymentStatus(
    paymentId: string,
    portOnePaymentId?: string,
  ): Promise<{ success: boolean; status?: PaymentStatus }> {
    try {
      const payment = await prisma.payment.findUnique({
        where: { id: paymentId }, include: { order: true },
      });
      if (!payment?.order) return { success: false };
      const externalId = portOnePaymentId || payment.order.merchantUid;
      // Existing checkout uses the server-issued merchantUid as PortOne's ID.
      if (externalId !== payment.order.merchantUid) return { success: false };
      if (payment.status === PaymentStatus.COMPLETED) {
        return { success: true, status: PaymentStatus.COMPLETED };
      }
      if (!canRecheckPayment(payment)) return { success: false, status: payment.status };
      const evidence = await portOneService.getPayment(externalId);
      let customData: { orderId?: string; paymentId?: string };
      try { customData = JSON.parse(evidence.customData || 'null'); }
      catch { return { success: false }; }
      if (
        evidence.id !== externalId ||
        !customData || customData.orderId !== payment.orderId ||
        customData.paymentId !== payment.id ||
        evidence.amount?.total !== payment.amount ||
        payment.amount !== payment.order.amount ||
        evidence.currency !== payment.currency ||
        payment.currency !== payment.order.currency ||
        (process.env.NODE_ENV === 'production' && evidence.channel?.type !== 'LIVE')
      ) return { success: false };

      const providerStatus = evidence.status.toUpperCase();
      if (!['PAID', 'FAILED', 'CANCELLED'].includes(providerStatus)) {
        return { success: false, status: PaymentStatus.PENDING };
      }
      return await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM payments WHERE id = ${paymentId} FOR UPDATE`;
        const current = await tx.payment.findUnique({ where: { id: paymentId }, include: { order: true } });
        if (!current) return { success: false };
        if (current.status === PaymentStatus.COMPLETED) {
          return { success: true, status: PaymentStatus.COMPLETED };
        }
        if (!canRecheckPayment(current)) return { success: false, status: current.status };
        if (!current.order || current.orderId !== payment.orderId || current.order.userId !== payment.order.userId ||
            current.order.merchantUid !== externalId || current.amount !== evidence.amount?.total ||
            current.amount !== current.order.amount || current.currency !== evidence.currency ||
            current.currency !== current.order.currency) return { success: false };
        // Unique impUid assignment and the grant commit together; any failure rolls back.
        const paid = providerStatus === 'PAID';
        const status = paid ? PaymentStatus.COMPLETED : PaymentStatus.FAILED;
        const provider = evidence.method?.provider?.toLowerCase() || evidence.channel?.easyPay?.provider?.toLowerCase();
        const methods: Record<string, string> = {
          PaymentMethodCard: 'card', PaymentMethodTransfer: 'transfer',
          PaymentMethodVirtualAccount: 'virtual_account',
        };
        await tx.payment.update({ where: { id: paymentId }, data: {
          impUid: externalId, status,
          paidAt: paid ? (evidence.paidAt ? new Date(evidence.paidAt) : new Date()) : null,
          ...(provider ? { easyPayProvider: provider, payMethod: ({ kakaopay: 'kakao', tosspay: 'toss', naverpay: 'naver' } as Record<string, string>)[provider] || provider } : {}),
          ...(!provider && evidence.method && methods[evidence.method.type] ? { payMethod: methods[evidence.method.type] } : {}),
        } });
        await tx.order.update({ where: { id: payment.orderId }, data: {
          status: paid ? OrderStatus.PAID : OrderStatus.CANCELLED,
        } });
        if (paid) await applyUserChatExtensionFromOrderTx(tx, payment.orderId);
        return { success: paid, status };
      });
    } catch (error) {
      console.error('결제 검증 실패:', error);
      return { success: false };
    }
  }

  /**
   * Payment와 Order 상태 동기화 (불일치 수정용)
   * Payment가 COMPLETED인데 Order가 PENDING인 경우 수정
   * @param paymentId - Payment ID
   */
  async syncPaymentAndOrderStatus(paymentId: string): Promise<{ success: boolean; synced: boolean }> {
    try {
      const payment = await prisma.payment.findUnique({
        where: { id: paymentId },
        include: { order: true },
      });

      if (!payment || !payment.order) {
        return { success: false, synced: false };
      }

      // Payment가 COMPLETED인데 Order가 PENDING이면 동기화
      if (payment.status === PaymentStatus.COMPLETED && payment.order.status === OrderStatus.PENDING) {
        await prisma.$transaction(async (tx) => {
          await tx.order.update({
            where: { id: payment.order.id },
            data: {
              status: OrderStatus.PAID,
              updatedAt: new Date(),
            },
          });
        });
        console.log(`[동기화] Payment ${paymentId}와 Order ${payment.order.id} 상태 동기화 완료`);
        return { success: true, synced: true };
      }

      // Payment가 FAILED인데 Order가 PENDING이면 동기화
      if (payment.status === PaymentStatus.FAILED && payment.order.status === OrderStatus.PENDING) {
        await prisma.$transaction(async (tx) => {
          await tx.order.update({
            where: { id: payment.order.id },
            data: {
              status: OrderStatus.CANCELLED,
              updatedAt: new Date(),
            },
          });
        });
        console.log(`[동기화] Payment ${paymentId}와 Order ${payment.order.id} 상태 동기화 완료 (FAILED)`);
        return { success: true, synced: true };
      }

      return { success: true, synced: false }; // 이미 동기화됨
    } catch (error) {
      console.error(`[동기화] Payment와 Order 상태 동기화 실패: ${paymentId}`, error);
      return { success: false, synced: false };
    }
  }
} 