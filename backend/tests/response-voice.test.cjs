const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
function load(file, imports = {}) {
  const module = { exports: {} };
  const output = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText;
  vm.runInNewContext(output, { module, exports: module.exports, console, process: { env: {} }, require(name) { if (!(name in imports)) throw new Error(`Unexpected dependency: ${name}`); return imports[name]; } });
  return module.exports;
}
const voice = load('src/prompts/responseVoice.ts');
for (const provider of ['OpenAI', 'Gemini']) {
  for (const mode of ['Chat', 'Document']) {
    test(`${provider} ${mode}: actual outgoing instruction keeps identity/topic/safety and JSON contracts`, async () => {
      let captured;
      const result = mode === 'Chat' ? { message: 'AI 개발자 진로에 관한 합성 답변', nextQuestions: ['어떤 업무가 궁금한가요?'] } : { title: '합성', summary: '참고용', content: '합성 본문 '.repeat(300), advice: ['의료진과 상의하세요.'], warnings: ['투자 결과를 보장하지 않습니다.'], chatPrompt: '궁금한 점을 알려주세요.' };
      const imports = {
        '../../prompts/responseVoice': voice,
        '../../prompts/chat/saju.prompt': load('src/prompts/chat/saju.prompt.ts', { '../responseVoice': voice }),
        '../../prompts/document/saju.prompt': load('src/prompts/document/saju.prompt.ts', { '../responseVoice': voice }),
        '../../prompts/chatFortunePrompt': { generateChatFortunePrompt: p => p.userInput },
        '../../prompts/documentFortunePrompt': { generateDocumentFortunePrompt: p => p.userInput },
        '../../utils/normalizeFortuneCopy': { normalizeChatResponseCopy: r => r, normalizeDocumentResponseCopy: r => r },
        openai: class { constructor() { this.chat = { completions: { create: async p => { captured = p; return { choices: [{ message: { content: JSON.stringify(result) } }] }; } } }; } },
        '@google/generative-ai': { GoogleGenerativeAI: class { getGenerativeModel(options) { return { generateContent: async p => { captured = { options, prompt: p }; return { response: { text: () => JSON.stringify(result) } }; } }; } } },
      };
      const exports = load(`src/services/ai/${provider}Service.ts`, imports);
      const service = new exports[`${provider}Service`]('synthetic-no-network');
      const response = await service[`generate${mode}Response`]({ category: 'CAREER', userInput: 'AI 개발자 진로가 궁금해요.' });
      const prompt = provider === 'OpenAI' ? captured.messages.map(m => m.content).join('\n') : captured.prompt;
      assert.ok(prompt.includes(voice.RESPONSE_VOICE));
      assert.ok(prompt.includes('AI 개발자 진로가 궁금해요.'));
      assert.ok(prompt.includes('정체를 직접 물으면 사실대로'));
      assert.ok(prompt.includes('의료·투자·안전 주의는 유지'));
      assert.match(prompt, /JSON/);
      if (mode === 'Chat') { assert.match(prompt, /message.*nextQuestions/); assert.equal(response.message, result.message); }
      else { assert.equal(response.warnings[0], result.warnings[0]); }
    });
  }
}
