import { lunarToSolar, solarToLunar } from 'manseryeok';
import { reportYear } from '../prompts/reportStructure';
import { annualCalendar } from './sajuCalendar';

export function weekendFacts(input: string) {
  const found = /(20\d{2})년\s*(1[0-2]|0?[1-9])월/.exec(input);
  if (!found || !/주말/.test(input) || /음력/.test(input)) return;
  const year = Number(found[1]), month = Number(found[2]);
  const days = Array.from({ length: new Date(Date.UTC(year, month, 0)).getUTCDate() }, (_, i) => i + 1);
  const weekends = days.filter(day => [0, 6].includes(new Date(Date.UTC(year, month - 1, day)).getUTCDay()));
  return year + '년 ' + month + '월 주말은 총 ' + weekends.length + '일(' + weekends.join(', ') + '일)입니다.';
}

export function calendarAdvice(category: string, input: string, message: string, history: string) {
  if (category === 'LUCKY_DAY') {
    const facts = weekendFacts(input);
    if (!facts) return message;
    const lines = message.split(/(?<=[.!?])\s+|\n+/);
    const keep = lines.filter(line => !/주말.{0,12}(?:총\s*)?\d+\s*일(?:[이입(]|로|입니다)|총\s*\d+\s*일[ (]|(?:\d+일?[,\s]+){3,}\d+일/.test(line));
    return keep.length === lines.length ? message : [facts, ...keep].join('\n\n');
  }
  if (category !== 'NEW_YEAR' && category !== 'TOJEONG') return message;
  const year = reportYear(input, new Date(), history);
  const lunar = /음력\s*(1[0-2]|0?[1-9])월/.exec(input);
  if (category === 'TOJEONG' && lunar && /양력/.test(input) && !/윤달|윤\s*\d|생일/.test(input)) {
    const month = Number(lunar[1]);
    const specific = /음력\s*\d{1,2}월\s*(\d{1,2})일/.exec(input);
    if (specific) {
      if (!/언제|며칠|몇 월|변환/.test(input)) return message;
      const day = Number(specific[1]);
      try {
        const date = lunarToSolar(year, month, day, false);
        const check = solarToLunar(date.year, date.month, date.day);
        if (check.day === day && check.month === month && !check.isLeapMonth) {
          return year + '년 음력 ' + month + '월 ' + day + '일(평달)은 양력 ' + date.year + '년 ' + date.month + '월 ' + date.day + '일입니다.';
        }
      } catch { /* 존재하지 않는 음력 날짜는 다시 확인한다. */ }
      return '해당 음력 날짜를 확인할 수 없습니다. 연도와 평달·윤달 여부, 날짜를 확인해 주세요.';
    }
    const start = lunarToSolar(year, month, 1, false);
    const last = new Date(Date.UTC(start.year, start.month - 1, start.day + 29));
    if (solarToLunar(last.getUTCFullYear(), last.getUTCMonth()+1, last.getUTCDate()).day !== 30) last.setUTCDate(last.getUTCDate()-1);
    const range = year + '년 음력 ' + month + '월(평달)은 양력 ' + start.month + '월 ' + start.day + '일부터 ' + last.getUTCFullYear() + '년 ' + (last.getUTCMonth()+1) + '월 ' + last.getUTCDate() + '일까지입니다.';
    if (/같|구분|차이|비교|며칠|언제/.test(input)) return range + ' 음력 월은 초하루에 시작합니다. 풀이에 음력이라고 쓰여 있으면 양력 달력에서 이 기간을 표시하세요.';
  }
  if (category === 'TOJEONG' && /절입|절기/.test(message) && /음력|월별/.test(input) && !/절입|절기/.test(input)) {
    return '토정비결의 음력 월은 초하루부터 다음 초하루 전날까지입니다. 양력 월과 날짜가 달라지므로 먼저 풀이에 표시된 연도와 음력 월을 달력에서 찾아보세요. 그 기간에 예정된 한 가지 일을 적고, 앞달에 미뤄진 일과 겹치는지 점검하세요.';
  }
  if (/상반기/.test(input) && /하반기/.test(input) && /입춘|절입/.test(message)) {
    const practical = message.split(/(?<=[.!?])\s+|\n+/).filter(s => !/입춘|절입|월운|세운/.test(s));
    return [year + '년 상반기는 1~6월, 하반기는 7~12월입니다. 상반기에 목표 한 가지와 필요한 시간·비용을 기록하고 6월 말에 실제 결과와 비교하세요. 하반기에는 효과를 확인한 일만 늘리고 부담이 컸던 계획은 줄이세요.', ...practical].join('\n\n');
  }
  const cal = annualCalendar(year, '출생 정보 확인 필요');
  const years = Array.from(message.matchAll(/([갑을병정무기경신임계][자축인묘진사오미신유술해])년/g));
  const wrong = years.some(m => m[1] !== cal.입춘전[0] && m[1] !== cal.입춘후[0]);
  if (!wrong && !/음력\s*절기|음력.{0,8}절입일.{0,6}(?:시작|바뀝|기준)/.test(message)) return message;
  const rest = message.split(/(?<=[.!?])\s+|\n+/).filter(line =>
    !/간지|절기|절입|음력|세운|월운|[갑을병정무기경신임계][자축인묘진사오미신유술해][년월]/.test(line));
  const anchor = year + '년은 입춘 전 ' + cal.입춘전[0] + '년, 입춘 후 ' + cal.입춘후[0] + '년입니다.';
  return [anchor, ...(/음력/.test(message + input) ? ['음력 월은 초하루에 시작하며 사주 월주가 바뀌는 절입일과 구분합니다.'] : []), ...rest].join('\n\n');
}
