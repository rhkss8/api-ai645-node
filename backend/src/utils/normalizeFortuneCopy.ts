import { groundedSajuMessage, sajuQuickQuestions } from './sajuResponse';
import { ChatResponse, DocumentResponse, isChatResponseV2 } from '../types/fortune';

const PHRASE_REPLACEMENTS: Array<[RegExp, string]> = [
  [/학습과 전문성 강화:?/gi, '실력을 키우는 흐름:'],
  [/재정 관리와 투자 전략:?/gi, '돈 흐름 관리 포인트:'],
  [/있사오니/gi, '있고'],
  [/이르러서는/gi, '되면'],
  [/이르러서/gi, '되면'],
  [/하오니/gi, '하니'],
];

function removeRepeatedPersonalAddress(text: string): string {
  return text
    .replace(/(^|\n+)([가-힣A-Za-z0-9]{2,12}) 님의 /g, '$1')
    .replace(/(^|\n+)([가-힣A-Za-z0-9]{2,12}) 님은 /g, '$1')
    .replace(/(^|\n+)([가-힣A-Za-z0-9]{2,12}) 님께서는 /g, '$1');
}

function paragraphizeLongProse(text: string): string {
  if (!text || text.includes('\n')) {
    return text;
  }

  const sentences = text
    .split(/(?<=[.!?]|다\.)\s+/)
    .map((item) => item.trim())
    .filter(Boolean);

  if (sentences.length < 4) {
    return text;
  }

  const paragraphs: string[] = [];
  for (let index = 0; index < sentences.length; index += 2) {
    paragraphs.push(sentences.slice(index, index + 2).join(' '));
  }

  return paragraphs.join('\n\n');
}

function normalizeLineCopy(text: string): string {
  let normalized = text.replace(/\r\n?/g, '\n');

  normalized = normalized
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/^\s*#+\s*/gm, '');

  for (const [pattern, replacement] of PHRASE_REPLACEMENTS) {
    normalized = normalized.replace(pattern, replacement);
  }

  normalized = normalized
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  normalized = removeRepeatedPersonalAddress(normalized);
  normalized = paragraphizeLongProse(normalized);

  return normalized;
}

export function normalizeDocumentResponseCopy(response: DocumentResponse, category?: string): DocumentResponse {
  const normalized = {
    ...response,
    title: normalizeLineCopy(response.title),
    summary: normalizeLineCopy(response.summary),
    content: normalizeLineCopy(response.content),
    advice: response.advice.map((item) => normalizeLineCopy(item)),
    warnings: response.warnings.map((item) => normalizeLineCopy(item)),
    chatPrompt: normalizeLineCopy(response.chatPrompt),
  };
  if ((!normalized.title || !normalized.summary || !normalized.content
    || !normalized.advice.length || !normalized.warnings.length
    || [...normalized.advice, ...normalized.warnings].some(item => !item))) {
    throw new Error('운세 리포트가 완성되지 않았습니다.');
  }
  return normalized;
}

export function normalizeChatResponseCopy(response: ChatResponse, category?: string, profile?: Record<string, unknown>): ChatResponse {
  if (isChatResponseV2(response)) {
    const message = normalizeLineCopy(response.message);
    if (!message) throw new Error('운세 상담 답변이 비어 있습니다.');
    if (category === 'SAJU') {
      const answer = groundedSajuMessage(message, profile);
      const suggestions = /[?？]$|알려주세요[.]?$/.test(answer) ? [] : sajuQuickQuestions(response.nextQuestions);
      return { message: answer, nextQuestions: suggestions.map(normalizeLineCopy) };
    }
    return {
      ...response,
      message,
      nextQuestions: [...new Set((response.nextQuestions || []).filter(item => typeof item === 'string').map(normalizeLineCopy).filter(Boolean))].slice(0, 2),
    };
  }

  return {
    ...response,
    summary: normalizeLineCopy(response.summary),
    points: response.points.map((item) => normalizeLineCopy(item)),
    tips: response.tips.map((item) => normalizeLineCopy(item)),
    disclaimer: normalizeLineCopy(response.disclaimer),
    nextQuestions: [...new Set((response.nextQuestions || []).filter(item => typeof item === 'string').map(normalizeLineCopy).filter(Boolean))].slice(0, 2),
  };
}
