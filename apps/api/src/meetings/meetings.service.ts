import { BadRequestException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'crypto';
import { AccessToken } from 'livekit-server-sdk';
import { AuthUser } from '../common/auth-user';
import { SupabaseDataService } from '../supabase/supabase.service';
import { recordActivity } from '../activity/activity-writer';

@Injectable()
export class MeetingsService {
  constructor(private readonly db: SupabaseDataService, private readonly config: ConfigService) {}

  get mediaStatus() { return { configured: !!this.config.get<string>('LIVEKIT_URL') && !!this.config.get<string>('LIVEKIT_API_KEY') && !!this.config.get<string>('LIVEKIT_API_SECRET'), recording: false }; }

  async mediaToken(user: AuthUser, meetingId: string) {
    const liveKitUrl = this.config.get<string>('LIVEKIT_URL');
    const apiKey = this.config.get<string>('LIVEKIT_API_KEY');
    const apiSecret = this.config.get<string>('LIVEKIT_API_SECRET');
    if (!liveKitUrl || !apiKey || !apiSecret) throw new ServiceUnavailableException('Áudio e vídeo ainda não estão configurados. Defina LIVEKIT_URL, LIVEKIT_API_KEY e LIVEKIT_API_SECRET na API.');
    const meeting = await this.db.meeting.findFirst({ where: { id: meetingId, companyId: user.companyId }, include: { participants: true } });
    if (!meeting) throw new NotFoundException('Reunião não encontrada');
    if (meeting.accessMode === 'PRIVATE' && meeting.createdById !== user.id && !meeting.participants.some((participant: any) => participant.userId === user.id)) throw new ForbiddenException('Você não foi convidado para esta reunião');
    const membership = meeting.participants.find((participant: any) => participant.userId === user.id);
    if (!membership?.joinedAt) throw new ForbiddenException('Entre na reunião antes de conectar o áudio e vídeo');
    const endsAt = new Date(meeting.startsAt.getTime() + meeting.durationMinutes * 60_000);
    if (endsAt <= new Date()) throw new BadRequestException('Esta reunião já foi encerrada');
    const token = new AccessToken(apiKey, apiSecret, { identity: user.id, name: user.name, ttl: `${Math.min(480, Math.max(meeting.durationMinutes, 30))}m` });
    token.addGrant({ roomJoin: true, room: meeting.id, canPublish: true, canSubscribe: true, canPublishData: true });
    return { url: liveKitUrl, token: await token.toJwt(), roomName: meeting.name, recording: false };
  }

  list(user: AuthUser) {
    return this.db.meeting.findMany({
      where: { companyId: user.companyId },
      include: { participants: true },
      orderBy: { startsAt: 'asc' },
    }).then((meetings: any[]) => meetings.filter((meeting) => meeting.accessMode !== 'PRIVATE' || meeting.createdById === user.id || meeting.participants.some((participant: any) => participant.userId === user.id)));
  }

  async create(user: AuthUser, body: { name: string; description?: string; startsAt: string; durationMinutes: number; accessMode?: string; participantIds?: string[] }) {
    const name = body.name?.trim();
    const startsAt = new Date(body.startsAt);
    if (!name || Number.isNaN(startsAt.getTime())) throw new BadRequestException('Nome e data/hora são obrigatórios');
    const durationMinutes = body.durationMinutes;
    const code = randomBytes(5).toString('hex').toUpperCase();
    const participantIds = [...new Set([user.id, ...(body.participantIds ?? [])])];
    const validParticipants = await this.db.user.findMany({ where: { id: { in: participantIds }, companyId: user.companyId, active: true }, select: { id: true } });
    const meeting = await this.db.meeting.create({
      data: {
        companyId: user.companyId,
        name,
        description: body.description?.trim() || null,
        startsAt,
        durationMinutes,
        accessMode: body.accessMode === 'PRIVATE' ? 'PRIVATE' : 'TEAM',
        code,
        createdById: user.id,
        participants: { create: validParticipants.map((participant: any) => ({ userId: participant.id })) },
      },
      include: { participants: true },
    });
    await this.db.notification.createMany({
      data: validParticipants.filter((participant: any) => participant.id !== user.id).map((participant: any) => ({
        companyId: user.companyId,
        userId: participant.id,
        title: 'Convite para reunião',
        body: name,
        href: `/meetings?code=${code}`,
      })),
    });
    if (meeting.accessMode === 'PRIVATE') {
      await Promise.all(validParticipants.map((participant: any) => recordActivity(this.db, user, {
        eventType: 'meeting.scheduled', module: 'meetings', title: 'Reunião agendada',
        entityType: 'meeting', entityId: meeting.id, targetUserId: participant.id,
        href: `/meetings?meetingId=${meeting.id}`,
      })));
    } else {
      await recordActivity(this.db, user, {
        eventType: 'meeting.scheduled', module: 'meetings', title: 'Reunião agendada',
        entityType: 'meeting', entityId: meeting.id, href: `/meetings?meetingId=${meeting.id}`,
      });
    }
    return meeting;
  }

  async getByCode(user: AuthUser, code: string) {
    const meeting = await this.db.meeting.findFirst({ where: { companyId: user.companyId, code: code.trim().toUpperCase() }, include: { participants: true } });
    if (!meeting) throw new NotFoundException('Reunião não encontrada');
    if (meeting.accessMode === 'PRIVATE' && meeting.createdById !== user.id && !meeting.participants.some((participant: any) => participant.userId === user.id)) {
      throw new ForbiddenException('Você não foi convidado para esta reunião');
    }
    return meeting;
  }

  async joinByCode(user: AuthUser, code: string) {
    const meeting = await this.getByCode(user, code);
    const endsAt = new Date(meeting.startsAt.getTime() + meeting.durationMinutes * 60_000);
    if (endsAt <= new Date()) throw new BadRequestException('Esta reunião já foi encerrada');
    if (meeting.accessMode === 'PRIVATE' && meeting.createdById !== user.id && !meeting.participants.some((participant: any) => participant.userId === user.id)) {
      throw new ForbiddenException('Você não foi convidado para esta reunião');
    }
    await this.db.meetingParticipant.upsert({
      where: { meetingId_userId: { meetingId: meeting.id, userId: user.id } },
      update: { joinedAt: new Date() },
      create: { meetingId: meeting.id, userId: user.id, joinedAt: new Date() },
    });
    return this.getByCode(user, code);
  }
}
