import type { ConversationLog } from '../entities/ConversationLog';
import { buildPreviousContextForAI } from './buildPreviousContextForAI';

/** 다른 문서 연결 이전 기록은 제외한다. 이전 답변은 사용자 진술과 구분한다. */
export function sajuHistory(logs: ConversationLog[], attachedAt?: string): string {
  const since = attachedAt === undefined ? -Infinity : Date.parse(attachedAt);
  const turns = logs.filter(log => log.userInput && log.createdAt.getTime() >= since);
  const recent = turns.slice(-5).map(log => buildPreviousContextForAI([log], { maxChars: 850 }));
  const older = turns.slice(0, -5);
  // 오래된 정정과 최초 고민을 우선하고 최근 발언을 시간순으로 유지한다.
  const selected = older.filter((log, index) =>
    index === 0 || index >= older.length - 8 || /정정|아니|잘못|바뀌|대신|사내/.test(log.userInput)
  );
  const history = selected.map(log => log.userInput.slice(0, 300)).join('\n').slice(-2400);
  return [history && '이전 사용자 발언 (뒤의 정정 우선):\n' + history, ...recent].filter(Boolean).join('\n\n');
}

/** 저장된 안내 문구나 메타데이터를 질문으로 보내지 않는다. */
export function sajuExcerpt(content: string, question: string): string {
  let text = content;
  try {
    const report = JSON.parse(content);
    text = [report?.summary, report?.content, report?.advice, report?.warnings]
      .flat().filter(v => typeof v === 'string').join('\n');
  } catch { /* 이전 일반 텍스트 리포트 */ }
  if (text.length <= 4000) return text;
  const terms = question.match(/[가-힣a-zA-Z0-9]{2,}/g) || [];
  const keywords = terms.flatMap(word => [word, word.replace(/(에서|으로|은|는|이|가|을|를|도|의|에)$/, '')])
    .filter(word => word.length >= 2);
  const match = keywords.sort((a, b) => b.length - a.length).find(word => text.includes(word));
  const start = match ? Math.max(0, text.indexOf(match) - 1600) : 0;
  return '[원문 일부] ' + text.slice(start, start + 4000);
}
