/**
 * 결제창 종료 기록. 실제 PG 환불이나 완료 결제의 권리 회수는 수행하지 않는다.
 */
import { PrismaClient, PaymentStatus, OrderStatus } from '@prisma/client';

export interface CancelPaymentParams {
  paymentId: string;
  userId: string;
  reason?: string; // 취소 사유
}

export interface CancelPaymentResult {
  success: boolean;
  paymentId?: string;
  orderId?: string;
  error?: string;
  message?: string;
}

export class CancelFortunePaymentUseCase {
  constructor(private readonly prisma: PrismaClient) {}

  async execute(params: CancelPaymentParams): Promise<CancelPaymentResult> {
    const { paymentId, userId } = params;

    try {
      // A checkout-close notification is not a provider refund. Serialize it with confirmation.
      const result = await this.prisma.$transaction(async (tx): Promise<CancelPaymentResult> => {
        await tx.$queryRaw`SELECT id FROM payments WHERE id = ${paymentId} FOR UPDATE`;
        const payment = await tx.payment.findUnique({
          where: { id: paymentId },
          include: { order: true },
        });
        if (!payment) {
          return { success: false, error: 'PAYMENT_NOT_FOUND', message: '결제 정보를 찾을 수 없습니다.' };
        }
        if (payment.order.userId !== userId) {
          return { success: false, error: 'PAYMENT_ACCESS_DENIED', message: '본인의 결제만 처리할 수 있습니다.' };
        }
        if (payment.status === PaymentStatus.CANCELLED || payment.status === PaymentStatus.USER_CANCELLED) {
          return { success: false, error: 'ALREADY_CANCELLED', message: '이미 처리된 요청입니다. 구매내역에서 결제 상태를 확인해 주세요.' };
        }
        if (payment.status !== PaymentStatus.PENDING || payment.order.status !== OrderStatus.PENDING || payment.paidAt != null) {
          return {
            success: false,
            error: 'CANNOT_CANCEL',
            message: '이 경로에서는 해당 결제를 취소할 수 없습니다. 구매내역에서 확인하거나 고객지원으로 문의해 주세요.',
          };
        }
        await tx.payment.update({ where: { id: paymentId }, data: { status: PaymentStatus.USER_CANCELLED } });
        const metadata = payment.order.metadata;
        await tx.order.update({ where: { id: payment.order.id }, data: {
          status: OrderStatus.USER_CANCELLED,
          metadata: {
            ...(metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : {}),
            checkoutClosedBeforeConfirmation: true,
          },
        } });
        // Delayed, verified PAID evidence may still reconcile this attempt; never revoke customer rights here.
        return {
          success: true,
          paymentId: payment.id,
          orderId: payment.order.id,
          message: '결제창 종료 요청을 기록했습니다. 실제 결제 여부가 불확실하면 고객지원으로 문의해 주세요.',
        };
      });

      return result;
    } catch (error: any) {
      console.error(`[결제 취소] 실패: paymentId=${paymentId}`, error);
      return {
        success: false,
        error: 'CANCEL_FAILED',
        message: error.message || '결제 취소에 실패했습니다.',
      };
    }
  }
}

