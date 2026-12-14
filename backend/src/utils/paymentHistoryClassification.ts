import { FortuneCategory, SessionMode } from '../types/fortune';

/** Resolve the same display/filter classification before pagination and during hydration. */
export function classifyPaymentHistory(metadata: any, session?: { category?: string; mode?: string } | null): {
  category?: FortuneCategory; mode?: SessionMode;
} {
  const validCategory = (value: unknown): value is FortuneCategory =>
    typeof value === 'string' && Object.values(FortuneCategory).includes(value as FortuneCategory);
  const validMode = (value: unknown): value is SessionMode => value === 'DOCUMENT' || value === 'CHAT';
  return {
    category: validCategory(session?.category) ? session.category : validCategory(metadata?.category) ? metadata.category : undefined,
    mode: validMode(session?.mode) ? session.mode : validMode(metadata?.mode) ? metadata.mode :
      metadata?.productType === 'CHAT_SESSION' ? SessionMode.CHAT :
      metadata?.productType === 'DOCUMENT_REPORT' ? SessionMode.DOCUMENT : undefined,
  };
}
