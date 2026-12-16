import { type Pillar, getTenGod, getBranchTenGod, calculateFourPillars, getSolarTermsOfYear, isValidSolarDate, lunarToSolar } from 'manseryeok';

type Inputs = Record<string, unknown>;
const kst = (date: Date) => new Date(date.getTime() + 9 * 3600000).toISOString().slice(0, 16) + '+09:00';

function natal(input: Inputs) {
  const { birthDate, birthTime, gender, solarLunar, birthDateType, isLeapMonth } = input;
  const calendar = solarLunar ?? birthDateType;
  if (typeof birthDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)
    || (calendar !== 'solar' && calendar !== 'lunar')
    || (solarLunar && birthDateType && solarLunar !== birthDateType)) return '생년월일·양음력 확인 필요';
  const year = Number(birthDate.slice(0, 4)), month = Number(birthDate.slice(5, 7)), day = Number(birthDate.slice(8));
  if (year < 1900 || year > 2100) return '계산 범위 밖';
  if (calendar === 'lunar' && typeof isLeapMonth !== 'boolean') {
    try {
      lunarToSolar(year, month, 1, true);
      return '평달·윤달 확인 필요';
    } catch { /* 이 해에 해당 윤달이 없으면 평달 날짜를 아래에서 검증한다. */ }
  }
  const date = calendar === 'lunar' ? lunarToSolar(year, month, day, isLeapMonth === true) : { year, month, day };
  if (!isValidSolarDate(date.year, date.month, date.day)) return '날짜 확인 필요';

  const time = typeof birthTime === 'string' ? birthTime : '';
  const exact = /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
  const start = Number(time.slice(0, 2));
  const interval = /^\d\d-\d\d$/.test(time) && start < 24 && start % 2 === 1 && Number(time.slice(3)) === (start + 2) % 24;
  // 자시는 입력한 생일의 00시대와 23시대 모두 확인한다. 일 경계는 KST 자정이다.
  const from = exact ? start * 60 + Number(time.slice(3)) : interval && start !== 23 ? start * 60 : 0;
  const to = exact ? from : interval && start !== 23 ? from + 119 : 1439;
  const at = (minutes: number) => calculateFourPillars({
    ...date, hour: Math.floor(minutes / 60), minute: minutes % 60,
    gender: gender === 'male' || gender === 'female' ? gender : undefined,
  });
  const a = at(from), b = from === to ? a : at(to);
  if (a.yearString !== b.yearString || a.monthString !== b.monthString) return '절입 경계로 출생 시각 확인 필요';
  const showHour = (exact || interval) && a.hourString === b.hourString;
  const luck = a.luckPillars;
  return {
    연주: [a.yearString, a.yearElement, a.tenGods.year],
    월주: [a.monthString, a.monthElement, a.tenGods.month],
    일간: a.day.heavenlyStem,
    일주: [a.dayString, a.dayElement, a.tenGods.day],
    시주: showHour ? [a.hourString, a.hourElement, a.tenGods.hour] : '미상',
    대운: showHour && luck && luck.startAge === b.luckPillars?.startAge
      ? luck.pillars.map(p => ({ 시작나이_근사: p.age, 간지: p.korean })) : '시각 또는 성별 미확정으로 보류',
  };
}

export function sajuNatal(input: Inputs) {
  try { return natal(input); } catch { return '출생 정보 확인 필요'; }
}

/** 요청자가 넘긴 계산 결과를 사용하지 않고 한국 표준시 기준으로 다시 산출한다. */
export function sajuCalendar(input: Inputs, now = new Date()) {
  const time = kst(now);
  const year = Number(time.slice(0, 4));
  const terms = [year - 1, year, year + 1].flatMap(y => getSolarTermsOfYear(y));
  const current = terms.filter(t => t.date <= now).pop();
  const next = terms.find(t => t.date > now && t.index % 2 === 0);
  const today = calculateFourPillars({ year, month: Number(time.slice(5, 7)), day: Number(time.slice(8, 10)),
    hour: Number(time.slice(11, 13)), minute: Number(time.slice(14, 16)) });
  const 명식 = sajuNatal(input);
  return { 기준: '한국 표준시, 자정 일진 변경, 진태양시 보정 없음', 현재: time,
    절기: current?.name, 다음절입: next && [next.name, kst(next.date)],
    세운: today.yearString, 월운: today.monthString, 일진: today.dayString, 명식 };
}

/** 달력의 연초와 입춘을 구분하고, 절입 전후의 두 월주를 함께 제공한다. */
export function annualCalendar(year: number, natalChart: ReturnType<typeof sajuCalendar>["명식"]) {
  const dayMaster = typeof natalChart === 'object' ? natalChart.일간 : undefined;
  const pillars = (year: number, month: number) =>
    calculateFourPillars({ year, month, day: 15, hour: 12, minute: 0 });
  const describe = (pair: Pillar) => {
    const label = pair.heavenlyStem + pair.earthlyBranch;
    return dayMaster ? [label, getTenGod(dayMaster, pair.heavenlyStem), getBranchTenGod(dayMaster, pair.earthlyBranch)] : [label];
  };
  const january = pillars(year, 1);
  let previous = pillars(year - 1, 12).month;
  const months = getSolarTermsOfYear(year).filter(t => t.index % 2 === 0).map(term => {
    const month = term.index / 2 + 1;
    const after = pillars(year, month).month;
    const row = { 월: month, 절입: term.name, 한국시각: kst(term.date), 이전: describe(previous), 이후: describe(after) };
    previous = after;
    return row;
  });
  return { 대상연도: year, 표기: '간지, 일간 기준 천간·지지 십신(명식 있을 때만)',
    입춘전: describe(january.year), 입춘후: describe(pillars(year, 2).year), 월별: months };
}
