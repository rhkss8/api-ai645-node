/**
 * Google Gemini 서비스 구현
 */
import { GoogleGenerativeAI } from '@google/generative-ai';
import { IAIService, AIGenerateChatParams, AIGenerateDocumentParams } from '../../interfaces/IAIService';
import { ChatResponse, DocumentResponse } from '../../types/fortune';
import { generateChatFortunePrompt } from '../../prompts/chatFortunePrompt';
import { generateDocumentFortunePrompt } from '../../prompts/documentFortunePrompt';
import { SAJU_CHAT_SYSTEM } from '../../prompts/chat/saju.prompt';
import { SAJU_DOCUMENT_SYSTEM, SAJU_CHAT_INVITATION } from '../../prompts/document/saju.prompt';
import { RESPONSE_VOICE } from '../../prompts/responseVoice';
import { normalizeChatResponseCopy, normalizeDocumentResponseCopy } from '../../utils/normalizeFortuneCopy';

export class GeminiService implements IAIService {
  private genAI: GoogleGenerativeAI;
  private modelName: string;

  /**
   * Gemini 모델 이름 설정
   * 사용 가능한 모델: 'gemini-pro', 'gemini-1.5-pro', 'gemini-1.5-flash', 'gemini-2.5-pro', 'gemini-2.5-flash' 등
   * Google AI Studio에서 사용 가능한 모델을 확인하세요: https://aistudio.google.com/
   * 
   * 참고: gemini-2.5-pro는 무료 티어 할당량이 제한적이므로, 할당량 초과 시 gemini-2.5-flash 사용 권장
   */
  private static readonly DEFAULT_MODEL_NAME = 'gemini-2.5-flash';

  constructor(apiKey?: string, modelName: string = GeminiService.DEFAULT_MODEL_NAME) {
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY가 설정되지 않았습니다.');
    }
    this.genAI = new GoogleGenerativeAI(apiKey);
    this.modelName = modelName;
  }

  async generateChatResponse(params: AIGenerateChatParams): Promise<ChatResponse> {
    try {
      const prompt = generateChatFortunePrompt({
        category: params.category,
        userInput: params.userInput,
        previousContext: params.previousContext,
        userData: params.userData,
        hasImageInput: Boolean(params.image),
      });

      const model = this.genAI.getGenerativeModel({ 
        model: this.modelName,
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 10000,
          responseMimeType: 'application/json',
        },
      });

      const systemInstruction = params.category === 'SAJU'
        ? SAJU_CHAT_SYSTEM
        : `포포춘 운세 상담을 제공합니다. ${RESPONSE_VOICE} 응답은 반드시 JSON만 출력하며, 허용되는 키는 "message"(읽기 쉬운 본문)와 "nextQuestions"(배열) 두 개뿐입니다. summary, points, tips, disclaimer 등 다른 키는 사용하지 마세요.`;
      const fullPrompt = `${systemInstruction}\n\n${prompt}\n\n중요: JSON만 반환. 키는 message와 nextQuestions만 사용.`;

      const result = params.image
        ? await model.generateContent([
            { text: fullPrompt },
            {
              inlineData: {
                mimeType: params.image.mimeType,
                data: params.image.base64Data,
              },
            },
          ])
        : await model.generateContent(fullPrompt);

      // 응답 확인 및 에러 처리
      if (!result || !result.response) {
        console.error('Gemini 응답 객체가 없습니다:', { result });
        throw new Error('Gemini 응답을 받지 못했습니다.');
      }

      // finishReason 확인
      const finishReason = result.response.candidates?.[0]?.finishReason;
      if (finishReason === 'MAX_TOKENS') {
        throw new Error('운세 답변이 중간에 잘렸습니다.');
      }

      // 응답 텍스트 추출 (여러 방법 시도)
      let response = result.response.text();
      
      // text()가 비어있으면 candidates에서 직접 추출 시도
      if (!response || response.trim().length === 0) {
        const candidate = result.response.candidates?.[0];
        if (candidate?.content?.parts) {
          response = candidate.content.parts
            .map((part: any) => part.text || '')
            .join('');
        }
      }

      if (!response || response.trim().length === 0) {
        console.error('Gemini 응답이 비어있습니다:', {
          response,
          finishReason,
          candidates: result.response.candidates,
          promptLength: fullPrompt.length,
        });
        throw new Error('Gemini 응답이 비어있습니다.');
      }

      // JSON 파싱 (마크다운 코드 블록 제거)
      let cleanedResponse = response.trim();
      if (cleanedResponse.startsWith('```json')) {
        cleanedResponse = cleanedResponse.replace(/^```json\s*/, '').replace(/\s*```$/, '');
      } else if (cleanedResponse.startsWith('```')) {
        cleanedResponse = cleanedResponse.replace(/^```\s*/, '').replace(/\s*```$/, '');
      }

      // Gemini가 작은따옴표 앞에 JSON에 없는 이스케이프를 간혹 추가한다.
      // 유효한 이중 역슬래시와 그 외 JSON 문법은 보존한다.
      const json = cleanedResponse.replace(/\\\\|\\'/g, token => token === "\\'" ? "'" : token);
      let parsed;
      try {
        parsed = JSON.parse(json);
      } catch (error) {
        // 본문 속 인용부호와 문자열 연결 표기만 복구한다. 잘린 응답이나 필드가 더 있는 객체는 거부한다.
        const parts = /^\s*\{\s*"message"\s*:\s*"([^{}]*)"\s*,\s*"nextQuestions"\s*:\s*(\[[^\]]*\])\s*\}\s*$/s.exec(json);
        if (!parts || /"\s*,\s*"[^"]+"\s*:/.test(parts[1]!)) throw error;
        // 모델이 문자열을 "..." + "..." 형태로 나눠 쓴 경우에도 코드는 실행하지 않는다.
        const body = parts[1]!.replace(/\\.|"\s*\+\s*"/gs, token => token.startsWith('"') ? '' : token);
        const repaired = body.replace(/\\.|"/gs, token => token === '"' ? '\\"' : token);
        parsed = { message: JSON.parse('"' + repaired + '"'), nextQuestions: JSON.parse(parts[2]!) };
      }

      // 유효성 검증 (프롬프트 버전에 따라 스키마가 다를 수 있음)
      // V2: { message, nextQuestions? }
      if (parsed && typeof parsed.message === 'string') {
        if (!Array.isArray(parsed.nextQuestions)) {
          parsed.nextQuestions = [];
        }
        return normalizeChatResponseCopy(parsed as ChatResponse, params.category, params.userData, params.userInput, params.previousContext, Boolean(params.image));
      }

      // V1 수신 시 V2로 변환 (프롬프트는 message+nextQuestions만 요구하나, 모델이 구 형식으로 올 경우 한 덩어리로 합침)
      if (parsed && typeof parsed.summary === 'string') {
        const points = Array.isArray(parsed.points) ? parsed.points : [];
        const tips = Array.isArray(parsed.tips) ? parsed.tips : [];
        const extra = [...points, ...tips]
          .map((p: string) => (typeof p === 'string' ? p.replace(/^[-*•]\s*/, '') : ''))
          .filter(Boolean)
          .join(' ');
        const oneBlock = extra ? `${parsed.summary}\n\n${extra}` : parsed.summary;
        const nextQuestions = Array.isArray(parsed.nextQuestions) ? parsed.nextQuestions : [];
        return normalizeChatResponseCopy({ message: oneBlock, nextQuestions } as ChatResponse, params.category, params.userData, params.userInput, params.previousContext, Boolean(params.image));
      }

      throw new Error('Gemini 응답 형식이 올바르지 않습니다. message 또는 summary 필드가 필요합니다.');
    } catch (error) {
      console.error('채팅형 운세 응답 생성 중 오류:', error);
      // 상위 레이어에서 재시도/폴백 판단할 수 있도록 status/cause 보존
      const wrapped: any = new Error('운세 응답 생성에 실패했습니다.');
      wrapped.status = (error as any)?.status;
      wrapped.statusText = (error as any)?.statusText;
      wrapped.cause = error;
      throw wrapped;
    }
  }

  async generateDocumentResponse(params: AIGenerateDocumentParams): Promise<DocumentResponse> {
    try {
      const requestedAt = new Date();
      const prompt = generateDocumentFortunePrompt({
        category: params.category,
        userInput: params.userInput,
        userData: params.userData,
      });

      const model = this.genAI.getGenerativeModel({ 
        model: this.modelName,
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: params.category === 'NEW_YEAR' || params.category === 'TOJEONG' ? 16000 : 10000,
          responseMimeType: 'application/json',
        },
      });

      const systemInstruction = params.category === 'SAJU'
        ? SAJU_DOCUMENT_SYSTEM
        : `포포춘 운세 리포트입니다. ${RESPONSE_VOICE} 지정된 항목과 순서를 지켜 완결된 JSON만 반환하세요.`;
      const fullPrompt = `${systemInstruction}\n\n${prompt}`;

      const result = await model.generateContent(fullPrompt);

      // 응답 확인 및 에러 처리
      if (!result || !result.response) {
        console.error('Gemini 응답 객체가 없습니다:', { result });
        throw new Error('Gemini 응답을 받지 못했습니다.');
      }

      // finishReason 확인
      const finishReason = result.response.candidates?.[0]?.finishReason;
      if (finishReason === 'MAX_TOKENS') {
        throw new Error('운세 답변이 중간에 잘렸습니다.');
      }

      // 응답 텍스트 추출 (여러 방법 시도)
      let response = result.response.text();
      
      // text()가 비어있으면 candidates에서 직접 추출 시도
      if (!response || response.trim().length === 0) {
        const candidate = result.response.candidates?.[0];
        if (candidate?.content?.parts) {
          response = candidate.content.parts
            .map((part: any) => part.text || '')
            .join('');
        }
      }

      if (!response || response.trim().length === 0) {
        console.error('Gemini 응답이 비어있습니다:', {
          response,
          finishReason,
          candidates: result.response.candidates,
          promptLength: fullPrompt.length,
        });
        throw new Error('Gemini 응답이 비어있습니다.');
      }

      // JSON 파싱 (마크다운 코드 블록 제거)
      let cleanedResponse = response.trim();
      if (cleanedResponse.startsWith('```json')) {
        cleanedResponse = cleanedResponse.replace(/^```json\s*/, '').replace(/\s*```$/, '');
      } else if (cleanedResponse.startsWith('```')) {
        cleanedResponse = cleanedResponse.replace(/^```\s*/, '').replace(/\s*```$/, '');
      }

      const parsed = JSON.parse(cleanedResponse) as Partial<DocumentResponse>;

      // 유효성 검증
      if (!parsed.title || !parsed.summary || !parsed.content || !parsed.advice || !parsed.warnings) {
        throw new Error('Gemini 응답 형식이 올바르지 않습니다.');
      }

      // chatPrompt가 없으면 기본값 설정
      const chatPrompt = params.category === 'SAJU'
        ? (typeof parsed.chatPrompt === 'string' && parsed.chatPrompt.trim()) || SAJU_CHAT_INVITATION
        : (typeof parsed.chatPrompt === 'string' && parsed.chatPrompt.trim()) || '이 풀이에서 지금 제 상황에 먼저 적용할 것은 무엇인가요?';

      // 날짜 설정 (Asia/Seoul 기준)
      const date = params.category === 'DAILY' && params.userData?.dailyTargetDate
        ? (parsed.date || params.userData.dailyTargetDate)
        : new Date(requestedAt.getTime() + 9 * 3600000).toISOString().slice(0, 10);

      const ensured: DocumentResponse = {
        title: parsed.title as string,
        date,
        summary: parsed.summary as string,
        content: parsed.content as string,
        advice: parsed.advice as string[],
        warnings: parsed.warnings as string[],
        chatPrompt,
      };

      return normalizeDocumentResponseCopy(ensured, params.category);
    } catch (error) {
      console.error('문서형 운세 리포트 생성 중 오류:', error);
      const source = error as {
        code?: string;
        status?: number;
        message?: string;
      };
      const wrapped = new Error('운세 리포트 생성에 실패했습니다.') as Error & {
        code?: string;
        status?: number;
        cause?: unknown;
      };
      wrapped.code = source.code;
      wrapped.status = source.status;
      wrapped.cause = error;
      throw wrapped;
    }
  }

  getModelName(): string {
    return this.modelName;
  }
}
