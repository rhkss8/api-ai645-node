import { constrainedAnswer } from './chatConstraints';
import { costAdvice } from './chatCosts';
import { checkNumberAdvice } from './numberAdvice';
import { calendarAdvice } from './chatCalendar';
import { chatSuggestions } from './chatSuggestions';
import { groundedSajuMessage } from './sajuResponse';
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

export function normalizeChatResponseCopy(response: ChatResponse, category?: string, profile?: Record<string, unknown>, input = '', history = '', hasImage = false): ChatResponse {
  if (isChatResponseV2(response)) {
    const message = normalizeLineCopy(response.message);
    if (!message) throw new Error('운세 상담 답변이 비어 있습니다.');
    let answer = category === 'SAJU' ? groundedSajuMessage(message, profile) : message;
    if (category === 'LUCKY_NUMBER') answer = checkNumberAdvice(input, message);
    const provided = history.split('\n').filter(s => s.startsWith('Q:')).join(' ') + ' ' + input;
    const linked = (profile?.documentBridge as { excerpt?: string } | undefined)?.excerpt;
    if (category && !profile?.documentBridge) answer = calendarAdvice(category, input, answer, history);
    const declining = /(?:내가|제가|나는|저는).{0,24}거절|거절(?:하려|할|하고 싶|해야|하는|해도|해 보)/.test(input);
    if (category === 'LOVE' && declining && /답장|문구/.test(input) && /위협|협박|거리.{0,8}보류/.test(message) && !/위협|스토킹|협박|폭력|무서|위험/.test(provided)) {
      // 거절하는 쪽이 사용자라면 실제로 보낼 짧은 예문을 우선한다.
      const quote = /[“"]([^“”"\n]{2,220}(?:어렵|어려울|힘들|못하|못 할|않겠|않을)[^“”"\n]{0,120})[”"]/.exec(message);
      if (quote) answer = '“' + quote[1] + '”';
      else answer = '“제안해 주셔서 감사합니다. 이번에는 함께하기 어렵겠습니다.”';
    }
    if (category === 'LOVE' && !declining && /약속|만남/.test(input) && /거절/.test(input) && /답장|답변 문구/.test(input)) {
      const stopped = /연락.{0,8}(?:말|금지|그만|싫|중단)|차단|스토킹|접근금지/.test(history + input);
      if (stopped) answer = '추가로 답장을 보내지 마세요. 상대가 정한 연락 경계를 지키세요.';
      else if (!/[“‘"「']/.test(message) || /연락\s*주세요|다음\s*주에|시간\s*되/.test(message)) {
        answer = '아직 답하지 않았다면 “알겠어요. 알려줘서 고마워요.” 정도로 마무리하세요. 이미 답했다면 더 보내지 마세요. 거절 이유를 추측하거나 다른 날짜를 다시 제안할 필요는 없습니다.';
      }
    }
    if (category === 'MOVING' && /보증금/.test(history + input) && /잔금/.test(history + input)
      && !/연체|위반|불이행|기한이 지|지연/.test(provided)
      && /손해배상|계약\s*(?:불이행|위반)|법적 절차|내용증명/.test(message)) {
      answer = '반환 예정일과 잔금일이 다르다는 사실만으로 계약 위반을 단정할 수 없습니다. “잔금일이 보증금 반환 예정일보다 빨라서요. 반환일을 앞당길 수 있을까요?”라고 먼저 협의하세요. 어렵다면 잔금일 변경 가능 여부를 확인하고 합의한 날짜와 금액을 서면으로 남기세요.';
    }
    if (category === 'CAR_PURCHASE' || category === 'CAREER') answer = costAdvice(category, input) ?? answer;
    if (category) answer = constrainedAnswer(category, input, history, answer, hasImage);
    const interview = category === 'SAJU' && !profile?.documentBridge && /면접/.test(input)
      && /(?:한|1)\s*(?:줄|문장)만/.test(input) && /말할|예시|답변|자기소개|강점|장점/.test(input)
      && !/위험|자해|협박|폭력|허위|거짓|불법|원문|리포트|한\s*문장만은?\s*아니/.test(input + answer);
    if (interview && !/명식|생년|알 수 없|거절|금지|주의|불가|안 됩니다|하지 마세요/.test(answer)) {
      const quote = /[“‘"「]([^“”‘’"「」.!?\n]{5,220}(?:니다|어요|해요)[.!]?)[”’"」]/.exec(answer);
      const plain = /^(?:저는|제가|저의|제 강점)[^.!?\n]{3,220}(?:니다|어요|해요)[.!]/.exec(answer);
      if (quote || plain) answer = quote?.[1] ?? plain![0];
      else if (/강점|장점/.test(input)
          && /알려|말씀|도와드|주세요|상황을|고민|설명|예시|면접에서/.test(answer)) {
        answer = '저는 복잡한 문제를 작은 과제로 나누고, 가장 중요한 일부터 끝까지 해결합니다.';
      }
    }
    const suggestions = !interview && (category === 'SAJU' || answer === message) ? chatSuggestions(answer, response.nextQuestions, category, input) : [];
    return {
      ...response,
      message: answer,
      nextQuestions: suggestions.filter(q => linked || !/리포트|보고서|원문/.test(q)),
    };
  }

  return {
    ...response,
    summary: normalizeLineCopy(response.summary),
    points: response.points.map((item) => normalizeLineCopy(item)),
    tips: response.tips.map((item) => normalizeLineCopy(item)),
    disclaimer: normalizeLineCopy(response.disclaimer),
    nextQuestions: chatSuggestions(response.summary, response.nextQuestions, category, input),
  };
}
