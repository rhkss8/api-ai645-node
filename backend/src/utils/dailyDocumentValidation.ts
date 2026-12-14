import { DocumentResponse } from '../types/fortune';

/** Enforce the promised sections before storing daily output; never synthesize a demo result. */
export function validateDailyDocument(document: DocumentResponse, targetDate: string): DocumentResponse {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) throw new Error('오늘의 운세 대상 날짜가 없습니다.');
  if (!document || typeof document.content !== 'string' || !document.summary ||
      !Array.isArray(document.advice) || !Array.isArray(document.warnings)) throw new Error('오늘의 운세 응답 형식이 올바르지 않습니다.');
  const required = ['전체운', '애정운', '금전운', '건강운', '학업/업무운', '행운 아이템', '행운 색', '행운 번호'];
  if (required.some(section => !document.content.includes(section))) throw new Error('오늘의 운세 필수 분야가 누락되었습니다.');
  const dates = document.content.match(/\d{4}-\d{2}-\d{2}/g) || [];
  if (dates.some(date => date !== targetDate) || (document.date && document.date !== targetDate)) {
    throw new Error('오늘의 운세 대상 날짜가 일치하지 않습니다.');
  }
  return { ...document, title: `${targetDate} 오늘의 운세`, date: targetDate };
}
