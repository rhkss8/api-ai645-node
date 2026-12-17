// 같은 주제의 사용자 발언만 검산한다. 조건을 확정할 수 없는 경우 원래 답변을 유지한다.
export function correctedAmounts(category: string, input: string, questions: string[]): string | undefined {
  const text = input.replace(/\s+/g, '');
  if (category === 'MONEY') return budget(text, questions);
  if (category === 'MOVING') return movingDates(text, questions);
  return undefined;
}

const won = (value: number) => value.toLocaleString('ko-KR') + '원';
const amount = (digits: string, unit: string) => Number(digits.replace(/,/g, '')) * (unit === '원' ? 1 : 10000);
const weekly = /매주|일주일|한주|주간|주당|주별/;

function budget(text: string, questions: string[]) {
  if (!weekly.test(text) && !/(?:아니고|아니라|다시|정정|수정)/.test(text)) return;
  let income: number | undefined, fixed: number | undefined, saving: number | undefined;
  let assumed = false, weeklyAsked = false;
  for (const line of [...questions, text]) {
    const q = line.replace(/\s+/g, '');
    if (/연봉|비교|추가|할부|외에|별도|이상|이하|[~〜%+-]|\d\.\d|\d천|\d억|\d만\d|말고|적금도/.test(q)) {
      income = fixed = saving = undefined;
      continue;
    }
    const fields = [...q.matchAll(/(월급|월수입|월소득|월실수령액?|고정비|고정지출|저축액?|월)(?:은|는|이|가|을|를)?(\d{1,3}(?:,\d{3})+|\d+)(만원|원|만)?(?:(?:이?아니고|이?아니라|에서)(\d{1,3}(?:,\d{3})+|\d+)(만원|원|만)?)?/g)];
    const count = fields.reduce((n, m) => n + (m[4] ? 2 : 1), 0);
    if ((q.match(/\d[\d,]*/g) ?? []).length !== count || (!count && q === text)) {
      income = fixed = saving = undefined;
      continue;
    }
    if (fields.length === 3) {
      income = fixed = saving = undefined;
      assumed = weeklyAsked = false;
    }
    if (fields.length && fields.length !== 3 && !/다시|정정|수정|아니고|아니라|에서/.test(q)) {
      income = fixed = saving = undefined;
      continue;
    }
    weeklyAsked ||= weekly.test(q);
    for (const m of fields) {
      const digits = m[4] ?? m[2]!;
      const unit = m[4] ? m[5] : m[3];
      if (!unit && Number(digits.replace(/,/g, '')) >= 10000) return;
      assumed ||= !unit;
      const value = amount(digits, unit ?? '만원');
      if (!Number.isSafeInteger(value * 12)) return;
      if (m[1]!.startsWith('고정')) fixed = value;
      else if (m[1]!.startsWith('저축')) saving = value;
      else income = value;
    }
  }
  if (!weeklyAsked || income === undefined || fixed === undefined || saving === undefined) return;
  const left = income - fixed - saving;
  const premise = assumed ? '단위가 없는 금액은 만 원으로 해석했습니다. ' : '';
  const formula = '월 수입 ' + won(income) + ' − 고정비 ' + won(fixed) + ' − 저축 ' + won(saving) + ' = ' + won(left) + '입니다.';
  if (left < 0) return premise + '매월 ' + won(-left) + ' 적자입니다. 주간 지출 여유가 없습니다.\n\n' + formula + ' 먼저 저축 목표나 고정비를 조정하세요.';
  return premise + '월 잔액은 ' + won(left) + '이고 주간 지출 상한은 ' + won(Math.floor(left * 12 / 52)) + '입니다.\n\n' + formula + ' 월 잔액 × 12 ÷ 52에서 원 미만은 버렸습니다.';
}

function movingDates(text: string, questions: string[]) {
  if (/말고|아니|않|취소|대출|계약|손해|위반|배상|고소|소송|고발|법|민사|형사|책임|처벌|이자|변호사|부당|신고|청구|개인|연체|지연|내용증명/.test(text)) return;
  const swap = /반대|맞바|뒤바|뒤집|서로바|바뀌|바뀐|바꼈/.test(text);
  if (swap) {
    if (/\d/.test(text) || !/날짜|두날|며칠|여유|먼저|잔금|보증금/.test(text)) return;
  } else if (!/며칠|몇일|비어|공백|여유|먼저|차이/.test(text)) return;
  const prior = swap ? [...questions].reverse().find(q => /\d/.test(q))?.replace(/\s+/g, '') : text;
  if (!prior || /년|음력|말고|아니|취소/.test(prior) || prior.match(/\d+/g)?.length !== 4) return;
  const dates = [...prior.matchAll(/(잔금|보증금)(?:일|받는날|반환일?|지급일?|입금일?)?(?:은|는|이|가)?(\d{1,2})(?:월|\/)(\d{1,2})일?/g)];
  const deposit = dates.find(m => m[1] === (swap ? '잔금' : '보증금'));
  const balance = dates.find(m => m[1] === (swap ? '보증금' : '잔금'));
  if (!deposit || !balance || Number(deposit[2]) !== Number(balance[2])) return;
  const month = Number(deposit[2]), first = Number(deposit[3]), last = Number(balance[3]);
  const limit = [31,28,31,30,31,30,31,31,30,31,30,31][month - 1];
  if (!limit || Math.min(first, last) < 1 || Math.max(first, last) > limit) return;
  const updated = (swap ? '처음 제시한 두 날짜를 맞바꾸면 ' : '') + '보증금 반환은 ' + month + '월 ' + first + '일, 잔금 지급은 ' + month + '월 ' + last + '일입니다. ';
  if (first === last) return updated + '같은 날로 차이는 0일입니다. 입금 시각과 이체 한도를 확인하세요.';
  return updated + (first < last ? '보증금이 먼저 들어와 ' + (last - first) + '일 여유가 있습니다.' : '잔금이 먼저라 ' + (first - last) + '일 동안 자금 공백이 생깁니다.');
}
