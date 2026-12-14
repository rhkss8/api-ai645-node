import { FortuneCategory } from '../types/fortune';

type RecoveryOrder = { status?: string; metadata?: unknown };
type RecoveryPayment = { status?: string; paidAt?: unknown; order?: RecoveryOrder | null };

/** Only unconfirmed attempts and newly marked checkout-close notifications can be reconciled. */
export function canRecheckPayment(payment?: RecoveryPayment | null): boolean {
  if (!payment?.order || payment.paidAt != null) return false;
  if (payment.status === 'PENDING' && payment.order.status === 'PENDING') return true;
  const metadata = payment.order.metadata;
  return payment.status === 'USER_CANCELLED' && payment.order.status === 'USER_CANCELLED' &&
    !!metadata && typeof metadata === 'object' && !Array.isArray(metadata) &&
    (metadata as Record<string, unknown>).checkoutClosedBeforeConfirmation === true;
}

/** A paid but entirely unused document purchase may explicitly start its first session. */
export function canStartPaidDocument(params: {
  order: RecoveryOrder;
  payment?: { status?: string } | null;
  session?: unknown;
  paymentDetail?: unknown;
  hasDocument: boolean;
}): boolean {
  const { order, payment, session, paymentDetail, hasDocument } = params;
  const metadata = order.metadata;
  if (order.status !== 'PAID' || payment?.status !== 'COMPLETED' || session || paymentDetail || hasDocument ||
      !metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return false;
  const data = metadata as Record<string, unknown>;
  return data.productType === 'DOCUMENT_REPORT' && typeof data.category === 'string' &&
    Object.values(FortuneCategory).includes(data.category as FortuneCategory) &&
    data.sessionId == null && data.documentId == null && (data.hasDocument == null || data.hasDocument === false);
}
