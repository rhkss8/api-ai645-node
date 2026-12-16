const { test } = require('node:test');
const assert = require('node:assert/strict');
require('ts-node/register/transpile-only');
const { FortuneCategory } = require('../src/types/fortune');
const { DocumentFortuneUseCase } = require('../src/usecases/DocumentFortuneUseCase');
const { DocumentChatBridgeBuilder } = require('../src/services/DocumentChatBridgeBuilder');
const { sajuExcerpt } = require('../src/utils/sajuConsultation');
const { loadPrompt } = require('../src/prompts/PromptLoader');
const { newYearSections } = require('../src/prompts/document/newYear.prompt');
const { sajuSections, reportYear, checkReport } = require('../src/prompts/reportStructure');
const { topicPrompt } = require('../src/prompts/topicConsultation');
const profile = { birthDate: '1999-09-10', solarLunar: 'solar', gender: 'male', birthTime: '12:00',
  dailyTargetDate: '2027-01-01', sajuCalendar: '외부계산무시', accessToken: '토큰제외' };

function fixture(category) {
  const names = category === 'NEW_YEAR' ? newYearSections(2027)
    : category === 'SAJU' ? sajuSections
    : category === 'DAILY' ? ['전체운', '애정운', '금전운', '건강운', '학업/업무운', '행운 아이템', '행운 색', '행운 번호']
    : topicPrompt(category, 'DOCUMENT').match(/^\[.+\]$/gm).map(h => h.slice(1,-1));
  return { title: '2027년 합성 검증', summary: '확정 입금 일정을 확인합니다.',
    content: names.map((name,i) => '[' + name + ']\n' + '검증용 ' + i + '번째 단락입니다. ' +
      '실제 해설이 아닌 계약 검증용 합성 문단입니다. '.repeat(9)).join('\r\n\r\n'),
    advice: ['입금일을 확인합니다.'], warnings: ['신규 고정비를 확인합니다.'], chatPrompt: '준비할 것은 무엇인가요?' };
}

test('한국 표준시 새해 경계, 지정 연도·생년·내년, 미확인 명식', () => {
  const before = new Date('2026-12-31T14:59:59Z');
  assert.equal(reportYear('올해',before),2026);
  assert.equal(reportYear('올해',new Date(+before + 1000)),2027);
  assert.equal(reportYear('2003년생 내년 흐름',before),2027);
  assert.equal(reportYear('2028년 신년운세\n2026년 계약',before),2028);
  const prompt = loadPrompt('NEW_YEAR','DOCUMENT',{userInput:'2027년 사업운'});
  assert.match(prompt,/개인 명식 없음/);
  assert.doesNotMatch(prompt,/현재 연도인|분기마다|2000자 이상/);
  assert.match(prompt,/"입춘후":\["정미"\]/);
});

for (const vendor of ['Gemini','OpenAI']) {
  test(vendor + ' 등록 21종 문서 생성→저장→발췌→후속 질문, 네트워크 없는 응답 대역', async t => {
    t.mock.method(console, 'error', () => {});
    const name = vendor + 'Service';
    const provider = new (require('../src/services/ai/' + name)[name])('synthetic');
    let prompt, answer, truncated = false;
    provider.openai = {chat:{completions:{create: async p => {
      prompt = p.messages.map(m=>m.content).join('\n');
      return {choices:[{finish_reason:truncated?'length':'stop',message:{content:JSON.stringify(answer)}}]};
    }}}};
    provider.genAI = {getGenerativeModel:()=>({generateContent:async p=>{
      prompt = p;
      return {response:{candidates:[{finishReason:truncated?'MAX_TOKENS':'STOP'}],text:()=>JSON.stringify(answer)}};
    }})};
    const saved = [];
    const useCase = new DocumentFortuneUseCase({create:async d=>saved.push(d)},{
      generateDocumentResponse:(category,userInput,userData)=>provider.generateDocumentResponse({category,userInput,userData})
    },new DocumentChatBridgeBuilder());
    for (const category of Object.values(FortuneCategory)) {
      answer = fixture(category);
      const userInput = '2027년 신년운세 사업 관련 확정 매출 $& {currentYear}';
      await useCase.execute('synthetic',category,userInput,profile);
      const row = saved.at(-1);
      assert.equal(row.category,category);
      assert.ok(prompt.includes(userInput));
      assert.doesNotMatch(prompt,/외부계산무시|토큰제외/);
      const report = JSON.parse(row.content);
      if (['NEW_YEAR','TOJEONG'].includes(category)) {
        assert.match(report.content,/입춘 전 병오 → 입춘 후 정미/);
        assert.equal(report.content.match(/\d\d\/\d\d \d\d:\d\d/g).length,12);
        assert.match(report.content,/\[6월\]\n06\/\d\d \d\d:\d\d 망종/);
        assert.match(prompt,/"입춘후":\["정미","[^"]+","[^"]+"\]/);
      }
      if(category === 'DAILY') assert.equal(report.date,profile.dailyTargetDate);
      const excerpt = sajuExcerpt(row.content,'6월과 7월 비교');
      answer = {message:'먼저 조건을 비교합니다.',nextQuestions:[]};
      await provider.generateChatResponse({category,userInput:'다음 달에 입금됩니다.',
        previousContext:'Q. 계약 시점 정정',userData:{documentBridge:{title:report.title,excerpt}}});
      assert.ok(prompt.includes('계약 시점 정정') && prompt.includes('다음 달에 입금됩니다.'));
      assert.match(prompt,/확정 입금 일정을/);
      assert.match(prompt,/1~2개/);
      assert.doesNotMatch(prompt,/외부계산무시|토큰제외|홍시를 사용/);
    }
    assert.equal(saved.length,21);
    truncated = true;
    await assert.rejects(provider.generateChatResponse({category:'LOVE',userInput:'질문'}));
    answer = fixture('NEW_YEAR');
    await assert.rejects(provider.generateDocumentResponse({category:'NEW_YEAR',userInput:'2027년 신년운세'}));
  });
}

test('연도와 월 누락, 중복된 월, 미완성 보고서 거부', () => {
  const doc = fixture('NEW_YEAR');
  assert.throws(()=>checkReport('NEW_YEAR',doc,2028));
  for(const content of [doc.content.replace('[3월]','[4월]'),doc.content.split('[12월]')[0],doc.content.slice(0,-206)]) {
    assert.throws(()=>checkReport('NEW_YEAR',{...doc,content},2027));
  }
});

test('연간 상담에서 이전 사용자 연도 유지, 새 정정 우선, 답변 속 연도 제외', () => {
  for (const category of ['NEW_YEAR','TOJEONG']) {
    const prompt = userInput => loadPrompt(category,'CHAT',{userInput,
      previousContext:'초기 요청: 2027년 운세\nQ: 2028년으로 정정\nA: 2029년은 제외하겠습니다.'});
    assert.match(prompt('6월은?'),/대상 연도는 2028년/);
    assert.match(prompt('2028년 아니고 2030년이에요'),/대상 연도는 2030년/);
    assert.match(prompt('내년은?'),new RegExp('대상 연도는 ' + reportYear('내년') + '년'));
  }
});

test('월 범위 및 여러 달 동시 비교와 대상 연도 모순 차단', () => {
  const doc = fixture('NEW_YEAR');
  for (const text of ['6~8월 비교','6월부터 8월까지','6·7·8월','6, 7, 8월은?']) {
    const excerpt = sajuExcerpt(JSON.stringify(doc),text);
    assert.deepEqual(excerpt.match(/\[\d+월\]/g),['[6월]','[7월]','[8월]']);
  }
  assert.throws(()=>checkReport('NEW_YEAR',{...doc,summary:'2026년 신년운세를 풀이합니다.'},2027));
  assert.doesNotThrow(()=>checkReport('NEW_YEAR',{...doc,summary:'2026년에 시작한 프로젝트를 점검합니다.'},2027));
});
