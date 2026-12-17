import type { ConversationLog } from '../entities/ConversationLog';
import { buildPreviousContextForAI } from './buildPreviousContextForAI';

/** 다른 문서 연결 이전 기록은 제외한다. 이전 답변은 사용자 진술과 구분한다. */
export function sajuHistory(logs: ConversationLog[], attachedAt?: string): string {
  const since = attachedAt === undefined ? -Infinity : Date.parse(attachedAt);
  const turns = logs.filter(log => log.userInput && log.createdAt.getTime() >= since);
  const recent = turns.slice(-5).map(log => {
    // 긴 답변의 마지막 확인 질문도 보존해야 다음 단답을 해석할 수 있다.
    const turn = buildPreviousContextForAI([log]);
    return turn.length <= 850 ? turn : turn.slice(0, 640) + '…' + turn.slice(-209);
  });
  const older = turns.slice(0, -5);
  // 오래된 정정과 최초 고민을 우선하고 최근 발언을 시간순으로 유지한다.
  const selected = older.filter((log, index) =>
    index === 0 || index >= older.length - 8 || /정정|아니|잘못|바뀌|대신|사내/.test(log.userInput)
  );
  const history = selected.map(log => 'Q: ' + log.userInput.slice(0, 300)).join('\n').slice(-2400);
  return [history && '이전 사용자 발언 (뒤의 정정 우선):\n' + history, ...recent].filter(Boolean).join('\n\n');
}

/** 저장된 안내 문구나 메타데이터를 질문으로 보내지 않는다. */
export function sajuExcerpt(content: string, question: string, history = ''): string {
  let text = content;
  let guidance = '';
  try {
    const report = JSON.parse(content);
    guidance = [report?.advice, report?.warnings].flat().filter(v => typeof v === 'string').join('\n');
    text = [report?.summary, report?.content, guidance]
      .flat().filter(v => typeof v === 'string').join('\n');
  } catch { /* 이전 일반 텍스트 리포트 */ }
  if (text.length <= 4000) return text;
  // 각 월은 독립된 문단이다. 1월과 11월을 혼동하거나 두 달을 비교할 때
  // 첫 달만 남기지 않도록 주제별 본문과 전체 요약을 함께 가져온다.
  const blocks = text.split(/\n+(?=[ \t]*\[[^\]\n]{1,50}\])/);
  if (blocks.length > 1) {
    const labels = blocks.map(block => block.match(/^\s*\[([^\]\n]+)\]/)?.[1] ?? '');
    const months = (source: string): string[] => {
      const matches = source.match(/(?<!\d)(?:1[0-2]|[1-9])월/g) ?? [];
      const result = new Set<string>(matches);
      for (const range of source.matchAll(/(?<!\d)(1[0-2]|[1-9])\s*월?\s*(?:~|～|–|-|부터|에서)\s*(1[0-2]|[1-9])월/g)) {
        const first = Number(range[1]), last = Number(range[2]);
        result.add(first + '월');
        for (let i = first + 1; i < last; i++) result.add(i + '월');
      }
      for (const list of source.matchAll(/(?<!\d)(?:(?:1[0-2]|[1-9])월?\s*[·,、]\s*)+(?:1[0-2]|[1-9])월/g)) {
        for (const number of list[0].match(/\d+/g) ?? []) result.add(number + '월');
      }
      return [...result];
    };
    const asked = months(question);
    const broad = !asked.length && /언제|시기|몇\s*월|어느\s*달|상반기|하반기|분기|비교|월별|연간|일 년|한 해/.test(question);
    const latestQuestion = history.split('\n').reverse().find(line => line.startsWith('Q:') && months(line).length);
    const target = asked.length || broad ? asked : months(latestQuestion ?? history);
    const fields = [
      [/취업|이직|직장|직업|사업|채용|영업/, /직업|직장|사업/],
      [/돈|투자|재물|금전|비용|매출|현금|대출/, /재물|금전/],
      [/결혼|배우자|연애|관계|부부/, /관계|부부|연애/],
      [/건강|체력|수면/, /건강/],
      [/시험|학업|공부/, /학업/],
    ] as const;
    const priority = labels.map((label, index) => {
      const month = months(label)[0];
      const relevant = fields.some(([query, topic]) => query.test(question) && topic.test(label));
      const exact = label && question.includes(label);
      return { index, rank: month ? (target.includes(month) ? 4 : 0)
        : relevant || exact ? 3 : /총평/.test(label) ? 2 : 1 };
    }).sort((a, b) => b.rank - a.rank);
    const selected = priority.filter(row => row.rank >= 3);
    if (selected.length && !broad) {
      const overview = blocks.filter((_, i) => !labels[i] || /총평|한 해의 흐름/.test(labels[i] ?? '')).join('\n').slice(0, 500);
      const size = Math.floor(2700 / selected.length);
      return ['[원문 일부]', overview, ...selected.map(row => blocks[row.index]?.slice(0, size)), guidance.slice(0, 600)].join('\n');
    }
    // 연간 비교에는 모든 월의 핵심을 포함한다.
    if (labels.filter(label => months(label).length).length === 12 && broad) {
      return '[원문 일부]\n' + blocks.map((block, i) => block.slice(0, months(labels[i] ?? '').length ? 215 : 130)).join('\n').slice(0, 3950);
    }
  }
  if (guidance && /조언|주의|보류|실행|확인/.test(question)) return '[원문 일부] ' + text.slice(0, 900) + '\n' + text.slice(-3000);
  const terms = question.match(/[가-힣a-zA-Z0-9]{2,}/g) || [];
  const keywords = terms.flatMap(word => [word, word.replace(/(에서|으로|은|는|이|가|을|를|도|의|에)$/, '')])
    .filter(word => word.length >= 2);
  const match = keywords.sort((a, b) => b.length - a.length).find(word => text.includes(word));
  const start = match ? Math.max(0, text.indexOf(match) - 1600) : 0;
  return '[원문 일부] ' + text.slice(start, start + 4000);
}
