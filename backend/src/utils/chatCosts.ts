const won = (value: number) => Math.round(value).toLocaleString('ko-KR') + '원';
const amount = (digits: string, unit?: string) => Number(digits.replace(/,/g, '')) * (unit === '만' ? 10000 : 1);

// 명시된 단일 견적만 검산한다. 대안 비교, 복수 금액, 불명확한 주기는 모델 답변을 유지한다.
export function costAdvice(category: string, input: string): string | undefined {
  const text = input.replace(/\s+/g, '').replace(/(연간|연|1년에)(보험료?)(?=\d)/g, '$2$1');
  if (/비교|아니라|에서부터|이상|이하|[~〜]|대신|차량두|두대|말고|제외|빼고/.test(text)) return;
  if (category === 'CAR_PURCHASE' && /월|매달/.test(text) && /얼마|부담|합계|총액|계산/.test(text)) {
    if (/(?:연간|연|1년에)(?:할부|주차|보험|정비|유류|연료)|\d[.]\d|\d천|\d만\d/.test(text)) return;
    const amounts = [...text.matchAll(/(?:매달|매월|월)?(할부금?|주차비?|보험료?|연료비|유류비|정비비)(?:은|는|가|이)?(1년에|연간|연|매달|매월|월)?([\d,]*\d)(만?)원/g)];
    if (amounts.length < 2 || amounts.length !== text.split('원').length - 1 || new Set(amounts.map(m => m[1])).size !== amounts.length) return;
    const parts = [];
    let total = 0;
    for (const m of amounts) {
      const label = m[1]!, value = amount(m[3]!, m[4]);
      const annual = /^(1년에|연간|연)$/.test(m[2] || '');
      if (!Number.isSafeInteger(value) || !value || (!m[2] && !/^(매달|매월|월)/.test(m[0]) && !(/^(주차|할부)/.test(label) && /매달|매월|월할부|월부담/.test(text)))) return;
      if (/보험/.test(label) && !m[2] && !/^매달|^매월|^월/.test(m[0])) return;
      total += annual ? value / 12 : value;
      parts.push(label + ' ' + (annual ? '(연 ' + won(value) + ' ÷ 12)' : won(value)));
    }
    return '입력한 항목의 월 부담은 ' + won(total) + '입니다.\n\n' + parts.join(' + ') + ' = 월 ' + won(total) + '입니다. 견적에서 빠진 운행비와 일회성 비용은 별도로 확인하세요.';
  }
  if (category === 'CAREER' && /통근|출퇴근/.test(text) && /총|연간|몇시간/.test(text)
      && !/분|반시간|시간반|연봉|추가|늘|줄|교통비|원|재택|시간씩더/.test(text)) {
    const days = /연(?:간)?(\d{1,3})일/.exec(text);
    const trip = /(편도|왕복)(?:로|가|은|이)?(한|두|\d+)시간/.exec(text);
    if (days && trip && Number(days[1]) > 0 && Number(days[1]) <= 366
        && text.match(/\d+|한시간|두시간/g)?.length === 2) {
      const hours = trip[2] === '한' ? 1 : trip[2] === '두' ? 2 : Number(trip[2]);
      const daily = trip[1] === '편도' ? hours * 2 : hours;
      if (daily > 0 && daily <= 24) return '연간 통근 시간은 총 ' + (daily * Number(days[1])) + '시간입니다. 하루 왕복 ' + daily + '시간 × 연 ' + days[1] + '일입니다.';
    }
  }
  if (category === 'CAREER' && /연봉/.test(text) && /오르|인상|올라/.test(text) && /통근/.test(text) && /늘|증가/.test(text)) {
    const raise = /연봉(?:이|은)?([\d,]*\d)(만?)원(?:이|씩)?(?:오르|인상|올라)/.exec(text);
    const hours = /하루(?:통근(?:시간)?(?:이|은)?)?(\d+)시간(?:이|씩)?(?:늘|증가)/.exec(text);
    const days = /연(?:간)?(\d+)일출근/.exec(text);
    if (!raise || !hours || !days || text.split('원').length !== 2 || /편도|세후|분|줄어/.test(text)) return;
    const extra = amount(raise[1]!, raise[2]), count = Number(days[1]) * Number(hours[1]);
    if (!Number.isSafeInteger(extra) || !count || Number(hours[1]) > 24 || Number(days[1]) > 366) return;
    return '추가 통근 1시간당 연봉 인상분은 약 ' + won(extra / count) + '입니다.\n\n하루 ' + hours[1] + '시간 × 연 ' + days[1] + '일 = ' + count + '시간입니다. 연봉 인상분 ' + won(extra) + '을 이 시간으로 나눈 값입니다. 세금과 추가 교통비를 빼고도 이 시간을 쓸 가치가 있는지 비교하세요.';
  }
  return;
}
