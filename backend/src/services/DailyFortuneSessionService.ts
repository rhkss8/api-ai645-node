import { createHash } from 'crypto';
import { PrismaClient } from '@prisma/client';
import { FortuneSession } from '../entities/FortuneSession';
import { PrismaFortuneSessionRepository } from '../repositories/impl/PrismaFortuneSessionRepository';
import { CustomError } from '../middlewares/errorHandler';
import { FormType, FortuneCategory, SessionMode } from '../types/fortune';
import { DocumentFortuneUseCase } from '../usecases/DocumentFortuneUseCase';

export interface DailyFortuneGrant {
  targetDate: string;
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  startedAt: string;
  documentId?: string;
}

/** Server-owned marker is accepted only on a matching daily session and deterministic ID. */
export function readDailyGrant(session: { id: string; userId: string; category: string; formType?: string | null; mode: string; userData?: unknown }): DailyFortuneGrant | null {
  const grant = (session.userData as Record<string, any> | null)?.dailyGrant;
  if (session.category !== 'DAILY' || session.formType !== 'DAILY' || session.mode !== 'DOCUMENT' ||
      !grant || !/^\d{4}-\d{2}-\d{2}$/.test(grant.targetDate) ||
      session.id !== dailySessionId(session.userId, grant.targetDate)) return null;
  return grant;
}

/** Stable per-user/date primary key protects claims across processes without a migration. */
export function dailySessionId(userId: string, date: string): string {
  return `daily_${createHash('sha256').update(JSON.stringify([userId, date])).digest('hex')}`;
}

export function kstDate(now = new Date()): string {
  return new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Failed/stalled claims never trigger another paid generation automatically. */
export function assertDailyGenerationAvailable(grant: DailyFortuneGrant, now = Date.now()): void {
  if (grant.status === 'FAILED') {
    throw new CustomError('오늘의 운세 생성에 실패했습니다. 오늘은 다시 생성하지 않습니다. 도움이 필요하면 고객지원에 문의해주세요.', 503, 'DAILY_GENERATION_FAILED');
  }
  if (grant.status === 'PENDING' && (!Number.isFinite(Date.parse(grant.startedAt)) || now - Date.parse(grant.startedAt) > 5 * 60 * 1000)) {
    throw new CustomError('오늘의 운세 생성이 지연되어 확인이 필요합니다. 고객지원에 문의해주세요.', 503, 'DAILY_GENERATION_STALLED');
  }
}

/** Keep birth inputs only; dates, grants, documents and entitlement metadata are server-owned. */
export function sanitizeDailyBirthData(raw: Record<string, any> | undefined): Record<string, string> {
  const data: Record<string, string> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new CustomError('생년월일 정보를 입력해주세요.', 400, 'INVALID_REQUEST');
  const birthDate = raw.birthDate;
  if (typeof birthDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate) ||
      !Number.isFinite(Date.parse(birthDate)) || new Date(birthDate).toISOString().slice(0, 10) !== birthDate || birthDate > kstDate()) {
    throw new CustomError('올바른 생년월일을 입력해주세요.', 400, 'INVALID_REQUEST');
  }
  data.birthDate = birthDate;
  if (!['male', 'female'].includes(raw.gender)) throw new CustomError('성별을 선택해주세요.', 400, 'INVALID_REQUEST');
  data.gender = raw.gender;
  data.birthDateType = raw.birthDateType || 'solar';
  if (!['solar', 'lunar'].includes(data.birthDateType!)) throw new CustomError('양력 또는 음력을 선택해주세요.', 400, 'INVALID_REQUEST');
  const time = raw.birthTime || 'unknown';
  const traditionalTimes = ['23-01', '01-03', '03-05', '05-07', '07-09', '09-11', '11-13', '13-15', '15-17', '17-19', '19-21', '21-23'];
  if (typeof time !== 'string' || (time !== 'unknown' && !traditionalTimes.includes(time) && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) throw new CustomError('올바른 출생 시간을 입력해주세요.', 400, 'INVALID_REQUEST');
  data.birthTime = time;
  if (raw.name != null) {
    if (typeof raw.name !== 'string' || raw.name.length > 40 || /[\r\n<>]/.test(raw.name)) throw new CustomError('이름을 확인해주세요.', 400, 'INVALID_REQUEST');
    data.name = raw.name.trim();
  }
  return data;
}

export class DailyFortuneSessionService {
  constructor(private readonly prisma: PrismaClient, private readonly documentUseCase: DocumentFortuneUseCase) {}

  /** Reserve before AI; a retry can only read the first request's immutable birth input. */
  async execute(userId: string, rawUserData?: Record<string, any>): Promise<FortuneSession> {
    const targetDate = kstDate();
    const id = dailySessionId(userId, targetDate);
    const reservation = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
      const repository = new PrismaFortuneSessionRepository(tx as PrismaClient);
      const existing = await repository.findById(id);
      if (existing) {
        const grant = readDailyGrant(existing);
        if (!grant) throw new CustomError('오늘의 운세 기록을 확인할 수 없습니다. 고객지원에 문의해주세요.', 503, 'DAILY_GENERATION_STALLED');
        assertDailyGenerationAvailable(grant);
        return { session: existing, created: false };
      }
      const birthData = sanitizeDailyBirthData(rawUserData);
      const dailyGrant: DailyFortuneGrant = { targetDate, status: 'PENDING', startedAt: new Date().toISOString() };
      const session = FortuneSession.create(id, userId, FortuneCategory.DAILY, SessionMode.DOCUMENT, 0,
        FormType.DAILY, `${targetDate} 한국시간 오늘의 운세를 알려주세요.`, { ...birthData, dailyGrant });
      session.validate();
      return { session: await repository.create(session), created: true };
    });
    if (reservation.created) void this.generate(reservation.session);
    return reservation.session;
  }

  private async generate(session: FortuneSession): Promise<void> {
    const grant = readDailyGrant(session)!;
    let generatedDocumentId: string | undefined;
    try {
      const { dailyGrant: _grant, ...birthData } = session.userData || {};
      const generated = await this.documentUseCase.execute(session.userId, FortuneCategory.DAILY,
        session.userInput!, { ...birthData, dailyTargetDate: grant.targetDate });
      generatedDocumentId = generated.documentId;
      if (!generatedDocumentId) throw new Error('문서가 저장되지 않았습니다.');
      await this.prisma.fortuneSession.update({ where: { id: session.id }, data: {
        userData: { ...session.userData, dailyGrant: { ...grant, status: 'COMPLETED', documentId: generatedDocumentId } },
      } });
    } catch (error) {
      console.error('오늘의 운세 생성 또는 저장 연결 실패:', session.id);
      // If the document was saved, leave PENDING for reconciliation instead of creating again.
      if (!generatedDocumentId) {
        try {
          await this.prisma.fortuneSession.update({ where: { id: session.id }, data: {
            userData: { ...session.userData, dailyGrant: { ...grant, status: 'FAILED' } },
          } });
        } catch { console.error('오늘의 운세 실패 상태 저장 실패:', session.id); }
      }
    }
  }
}
