const clarifyNumbers = '한 조합에 꼭 넣을 번호와 뺄 번호를 나누어 알려주세요. 1~45 중 서로 다른 번호 6개가 필요합니다.';
const validBall = (n: number) => Number.isInteger(n) && n >= 1 && n <= 45;

/** Only repair an existing Lotto recommendation, never turn an explanation into a pick. */
export function checkNumberAdvice(input: string, message: string): string {
  const request = input.replace(/\s+/g, '');
  if (!/(?:추천|뽑아|골라|조합|빼|제외|넣어|포함).*(?:줘|주세요|주십시오|부탁|알려줘|알려주세요)|(?:추천|추천해|뽑아|골라|조합|빼|제외|넣어)[.!]*$/.test(request)
    || /손실|잃|본전|만회|빚|대출|복구|미성년|학생|청소년|(?:^|저는|난|나)(?:고|중)[123]|(?:^|\D)(?:1[0-8]|[0-9])(?:살|세)|왜|어떻게|인가요|확률|하지마|말아/.test(request)) return message;

  const include = new Set<number>();
  const exclude = new Set<number>();
  const remaining = input.replace(/(\d+번?(?:\s*(?:과|와|,|랑|이랑|하고|및|·)\s*\d+번?)*)\s*(?:을|를|은|는|만)?\s*(빼|뺀|제외|없이|포함|넣|고정)/g,
    (_, group: string, action: string) => {
      const target = /빼|뺀|제외|없이/.test(action) ? exclude : include;
      for (const n of group.match(/\d+/g) ?? []) target.add(Number(n));
      return '';
    });
  if ([...include].some(n => exclude.has(n)) && !/아니고|정정|취소|대신/.test(request)) return clarifyNumbers;
  if (/미성년|청소년|거절|할수없|드릴수없|드리지않|못합니다|불가합니다|어렵|불가능|추천하지|않겠습니다|예시|지난회차/.test(message.replace(/\s+/g, ''))) return message;

  const lists = message.replace(/\*\*/g, '').match(/(?<![\d/])-?\d+(?:(?:\s*[,，·]\s*|[ \t]+)-?\d+){4,}(?![\d/])/g);
  const [list, second] = lists ?? [];
  if (!list || second) return message;

  if (/빼|제외|포함|고정|넣|홀수|짝수|끝수|이상|이하|부터|까지|[~〜]|말고/.test(remaining)
    || include.size > 6 || exclude.size > 39 || [...include].some(n => exclude.has(n))
    || [...include, ...exclude].some(n => !validBall(n))) return clarifyNumbers;

  const given = list.split(/[,，·\s]+/).map(Number);
  const result = new Set(include);
  for (const n of given) {
    if (result.size < 6 && validBall(n) && !exclude.has(n)) result.add(n);
  }
  if (given.length === 6 && result.size === 6 && given.every((n, i) => result.has(n) && (!i || n > given[i - 1]!))) return message;

  // Fill only missing slots, deterministically so retries keep the same combination.
  for (let n = 1; n <= 45 && result.size < 6; n++) {
    if (!exclude.has(n)) result.add(n);
  }
  const numbers = [...result].sort((a, b) => a - b).join(', ');
  return `재미로 참고할 로또 한 조합은 ${numbers}입니다. 모든 조합의 당첨 확률은 같습니다. 정해진 예산 안에서만 즐기고 손실을 만회하려고 추가 구매하지 마세요.`;
}
