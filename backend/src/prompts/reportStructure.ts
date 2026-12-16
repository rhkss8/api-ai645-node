import { FortuneCategory, DocumentResponse } from '../types/fortune';
import { annualCalendar, sajuNatal } from '../utils/sajuCalendar';
import { newYearSections } from './document/newYear.prompt';
import { validateTopic, validateSections } from './topicConsultation';

export const sajuSections = ['타고난 기질', '지금의 흐름', '일과 돈', '관계와 생활', '선택과 실행'];

/** 생년이나 계약일보다 상품에서 지정한 대상 연도를 우선한다. */
export function reportYear(text: string, now = new Date(), history = ''): number {
  const current = new Date(now.getTime() + 9 * 3600000).getUTCFullYear();
  const questions = Array.from(history.matchAll(/^(?:Q:|초기 요청:)\s*([^\n]*)/gm), m => m[1] ?? '');
  for (const utterance of [text, ...questions.reverse()]) {
    const selected = /^(20\d{2})\s*년\s*(?:신년운세|토정비결)/.exec(utterance);
    if (selected && utterance.includes('\n')) return Number(selected[1]);
    const years = utterance.match(/(?<!\d)20\d{2}\s*년(?!\s*(?:생|출생|\d{1,2}월\s*\d{1,2}일\s*생))|내년|다음\s*해|올해/g);
    const requested = years?.[years.length - 1];
    if (requested) return requested === '올해' ? current : /^20/.test(requested) ? Number(requested.slice(0, 4)) : current + 1;
  }
  return current;
}

/** 새로 생성한 원고에만 적용한다. 기존에 구매한 결과는 원래 형식으로 열 수 있다. */
export function checkReport(category: FortuneCategory, doc: DocumentResponse, year: number): void {
  if (category === FortuneCategory.DAILY) return;
  if (category === FortuneCategory.NEW_YEAR || category === FortuneCategory.TOJEONG) {
    const labels = (doc.summary + '\n' + doc.content).matchAll(/(20\d{2})\s*년\s*(?:신년운세|토정비결|총평|연간 운세)/g);
    if (/20\d{2}년/.exec(doc.title)?.[0] !== year + '년' || Array.from(labels).some(m => Number(m[1]) !== year)) {
      throw new Error('리포트 대상 연도가 일치하지 않습니다.');
    }
  }
  if (category !== FortuneCategory.NEW_YEAR && category !== FortuneCategory.SAJU) {
    validateTopic(category, doc);
    return;
  }
  const names = category === FortuneCategory.NEW_YEAR ? newYearSections(year) : sajuSections;
  validateSections(doc.content, names, i =>
    category === FortuneCategory.NEW_YEAR && i >= 6 && i < 18 ? 70 : 120);
}

/** 모델 문장과 구분되는 기준일과 명식 표기는 저장 전 서버에서 직접 붙인다. */
export function withCalendarNotes(category: FortuneCategory, doc: DocumentResponse, year: number,
  data: Record<string, unknown> = {}): DocumentResponse {
  const annual = category === FortuneCategory.NEW_YEAR || category === FortuneCategory.TOJEONG;
  if (!annual && category !== FortuneCategory.SAJU) return doc;
  const chart = sajuNatal(data);
  const notes: string[] = [];
  if (typeof chart === 'object') {
    notes.push(`원국 · 연주 ${chart.연주[0]} · 월주 ${chart.월주[0]} · 일주 ${chart.일주[0]} · 시주 ${Array.isArray(chart.시주) ? chart.시주[0] : '미상'}`);
  }
  let content = doc.content;
  if (annual) {
    const calendar = annualCalendar(year, chart);
    notes.push(`세운 · 입춘 전 ${calendar.입춘전[0]} → 입춘 후 ${calendar.입춘후.join(' · ')} (한국 시간)`);
    for (const row of calendar.월별) {
      const when = row.한국시각.slice(5, 16).replace('-', '/').replace('T', ' ');
      const basis = `${when} ${row.절입} · ${row.이전[0]} → ${row.이후.join(' · ')}`;
      content = content.replace(new RegExp('^([ \\t]*\\[' + row.월 + '월\\][ \\t]*\\n)', 'm'), '$1' + basis + '\n');
    }
  }
  if (notes.length) content = content.replace(/\n(?=[ \t]*\[[^\]\n]+\])/,
    '\n' + notes.join('\n') + '\n\n');
  return { ...doc, content };
}
