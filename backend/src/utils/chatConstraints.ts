import { correctedAmounts } from './chatCorrections';

// 현재 대화 주제의 사용자 발언만 제약 조건으로 쓴다. 과거 AI 답변은 사실의 출처가 아니다.
export function constrainedAnswer(category: string, input: string, history: string, answer: string, hasImage: boolean) {
  const questions = history.split('\n').filter(q => q.startsWith('Q: ')).map(q => q.slice(3));
  const text = input.replace(/\s+/g, '');
  const previous = questions[questions.length - 1]?.replace(/\s+/g, '') ?? '';
  const corrected = correctedAmounts(category, input, questions);
  if (corrected) return corrected;

  // 사용자가 순번으로 고른 경우에만 직전 실제 표시 목록을 참조한다.
  if (category === 'NAMING' && /책방|서점/.test(previous) && /전화.*인사/.test(text)
      && !/말고|아니|대신|제외|빼고|취소|각각|비교/.test(text)) {
    const order = text.match(/첫번째|첫째|1번|두번째|둘째|2번/g);
    const pair = /^A: ([가-힣]{2}), ([가-힣]{2})$/.exec(history.trim().split('\n').pop() ?? '');
    if (pair && order?.length === 1) {
      const name = pair[/^(첫|1)/.test(order[0]!) ? 1 : 2];
      return '안녕하세요, ' + name + '입니다. 무엇을 도와드릴까요?';
    }
  }
  if (category === 'NAMING' && /책방|서점/.test(text) && /(?:두|2)글자/.test(text)
      && /(?:두|2)개만/.test(text) && !/사람|아기|성씨|이유|설명|상표|등록|영어|포함|시작|끝나|반드시/.test(text)) {
    const excluded = input.match(/^\s*((?:[가-힣](?:[\s,·]+|(?=빼고|제외|금지)))+)(?:빼고|제외|금지)/);
    if (excluded) {
      const names = [...answer.matchAll(/[“‘"'「]([가-힣]{2})[”’"'」]/g)].map(m => m[1]!);
      const allowed = [...new Set([...names, '여백', '갈피', '서가', '문향', '온다', '봄날'])]
        .filter(name => ![...name].some(letter => excluded[1]!.includes(letter)));
      if (allowed.length >= 2) return allowed.slice(0, 2).join(', ');
    }
  }
  if (!hasImage && (category === 'HAND' || category === 'FACE')) {
    const uploaded = /(?:사진|셀카|이미지).{0,10}(?:올렸|보냈|보낸|첨부했|업로드했)|(?:올린|보낸|첨부한).{0,6}(?:사진|셀카|이미지)/.test(text);
    const instructions = /찍는법|촬영법|어떻게찍|어떻게올|올리는법|예시|일반적/.test(text);
    const claims = /(?:보내주신|올려주신|첨부하신|첨부된|제공된|공유하신|사진상|사진에서|사진 속|사진을 보|사진 속의|이미지 속).{0,45}(?:촬영되|흐리|흐릿|가려|보입|보여|보이네|확인됩|관찰됩|나타납|뚜렷|선명|그림자)/.test(answer);
    if (claims || (uploaded && !instructions && !/이전|지난|아까|기록|앞서|아까꺼/.test(text))) {
      const subject = category === 'HAND' ? '손목까지 나온 손바닥 사진' : '밝은 곳에서 찍은 정면 사진';
      return '이번 메시지에는 사진이 첨부되지 않았어요. 사진 선택을 눌러 ' + subject + '을 보내주세요. 사진 없이 궁금한 부분을 글로 설명해도 됩니다.';
    }
  }
  if (category === 'LOVE') {
    const decline = /(?:내가|제가|나는|저는).{0,18}거절(?:하려|할|하|하는|해|해야)|거절하는쪽|거절하려/.test(text);
    const exclude = /(?:다시|다음|연락|여지|재약속|또보).{0,18}(?:빼|제외|말고|금지|없이|넣지|하지마|남기지)/.test(text);
    const risk = /협박|폭력|위험|스토킹|차단|연락금지|연락.{0,6}(?:말라|말아|하지말|그만|중단|싫)|접근금지/.test([...questions, input].join(' ').replace(/\s+/g, ''));
    if (risk && /답장|보낼말/.test(text) && !decline && /연락.{0,8}(?:말라|하지말|차단|금지)|차단|접근금지/.test(questions.join(' ').replace(/\s+/g, ''))) {
      return '연락을 원하지 않는다는 의사를 존중해 추가 답장이나 우회 연락을 하지 마세요.';
    }
    if (!risk && exclude && (decline || /거절하려|거절하는쪽/.test(previous))) {
      return '“제안해 주셔서 감사하지만 이번 만남은 정중히 사양할게요.”';
    }
    if (!risk && !decline && /상대.{0,8}거절/.test(text) && /답장|보낼말/.test(text) && /한줄|한문장/.test(text)) {
      return '“알겠어요. 솔직하게 알려줘서 고마워요.”';
    }
  }
  if (category === 'DAILY') {
    const empty = /약속(?:이|은|도|하나도|이하나도)?(?:전혀|아예)?없/.test(text);
    if (empty && /취소|미뤄|미루/.test(text)) return '잡힌 약속이 없으니 취소할 일도 없어요. 오늘은 비어 있는 시간을 어떻게 쓸지 정해 보세요.';
    if (/약속(?:이|은|도|하나도)?없/.test(previous) && /짧게|글자|하나만|한줄/.test(text) && !/약속|새로/.test(text)) return '편히 쉬세요.';
  }
  if (category === 'TRAVEL' && /공항|비행기|항공편/.test(text + previous)
      && /공항|비행기|항공편/.test(answer) && /\d+\s*시/.test(answer)
      && !/소요|걸려|걸리|탑승마감|체크인마감|도착해야|이동시간은/.test(previous + text)) {
    const evening = /야시장|전날밤|늦은밤/.test(text) && /새벽|아침/.test(text + previous);
    const first = evening ? '전날 밤 일정은 줄여 수면과 이동 시간을 확보하세요. ' : '';
    if (evening || /몇시|언제출발|출발언제|공항.{0,10}언제/.test(text) || /공항\s*이동.{0,20}도착/.test(answer)) return first + '항공사가 안내한 공항 도착 권장 시각에서 숙소부터 공항까지의 이동 시간과 여유 시간을 빼야 합니다. 출발 공항과 숙소에서 걸리는 시간을 알려주세요.';
  }
  return answer;
}
