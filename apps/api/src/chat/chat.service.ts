import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthUser } from '../common/auth-user';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { SupabaseDataService } from '../supabase/supabase.service';
import {
  CreateGroupConversationDto,
  CreateChannelDto,
  ListMessagesQueryDto,
  SearchMessagesQueryDto,
  PrepareChatAttachmentDto,
} from './dto/chat.dto';

const CHAT_BUCKET = 'rary-chat';
const CHAT_FILE_TYPES: Record<string, string> = {
  'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'text/plain': 'txt', 'text/csv': 'csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
};

@Injectable()
export class ChatService {
  constructor(private readonly db: SupabaseDataService, private readonly audit: AuditService, private readonly config: ConfigService) {}

  async listChannels(user: AuthUser) {
    const channels = await this.db.conversation.findMany({
      where: { companyId: user.companyId, type: 'CHANNEL' },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      include: { participants: { select: { userId: true } } },
      take: 500,
    });
    return channels.filter((channel: any) => channel.visibility === 'PUBLIC' || channel.participants.some((member: any) => member.userId === user.id))
      .map((channel: any) => ({ id: channel.id, name: channel.name, description: channel.description, visibility: channel.visibility, membersCount: channel.participants.length, joined: channel.participants.some((member: any) => member.userId === user.id) }));
  }

  async createChannel(user: AuthUser, dto: CreateChannelDto) {
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('Informe o nome do canal');
    const memberIds = [...new Set((dto.memberIds ?? []).filter((id) => id !== user.id))];
    const members = memberIds.length ? await this.db.user.findMany({ where: { id: { in: memberIds }, companyId: user.companyId, active: true }, select: { id: true } }) : [];
    if (members.length !== memberIds.length) throw new BadRequestException('Um ou mais membros são inválidos');
    if (dto.visibility === 'PRIVATE' && !memberIds.length) throw new BadRequestException('Um canal privado precisa de ao menos um membro além de você');
    return this.db.conversation.create({
      data: { companyId: user.companyId, type: 'CHANNEL', name, description: dto.description?.trim() || null, visibility: dto.visibility, participants: { create: [user.id, ...memberIds].map((userId) => ({ userId })) } },
      include: { participants: { include: { user: { select: { id: true, name: true, active: true } } } } },
    });
  }

  async joinChannel(user: AuthUser, channelId: string) {
    const channel = await this.db.conversation.findFirst({ where: { id: channelId, companyId: user.companyId, type: 'CHANNEL' }, select: { id: true, visibility: true } });
    if (!channel) throw new NotFoundException('Canal não encontrado');
    if (channel.visibility !== 'PUBLIC') throw new ForbiddenException('Este canal é privado');
    await this.db.conversationParticipant.upsert({ where: { conversationId_userId: { conversationId: channelId, userId: user.id } }, create: { conversationId: channelId, userId: user.id }, update: {} });
    return { id: channelId, joined: true };
  }

  async searchMessages(user: AuthUser, query: SearchMessagesQueryDto) {
    const term = query.q.trim();
    if (term.length < 2) throw new BadRequestException('Digite ao menos dois caracteres para pesquisar');

    const results = await this.db.chatMessage.findMany({
      where: { body: { contains: term } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit ?? 20,
      include: {
        sender: { select: { id: true, name: true } },
        conversation: {
          select: {
            id: true,
            name: true,
            companyId: true,
            participants: { include: { user: { select: { id: true, name: true } } } },
          },
        },
      },
    });

    return results.filter((message: any) => message.conversation.companyId === user.companyId && message.conversation.participants.some((participant: any) => participant.userId === user.id))
      .slice(0, query.limit ?? 20).map(({ conversation, ...message }: any) => ({
      ...message,
      conversation: {
        id: conversation.id,
        name: conversation.name,
        peerName: conversation.name ?? conversation.participants.find((participant: any) => participant.userId !== user.id)?.user?.name ?? 'Conversa',
      },
    }));
  }

  async listConversations(user: AuthUser) {
    const memberships = await this.db.conversationParticipant.findMany({
      where: { userId: user.id, conversation: { companyId: user.companyId } },
      orderBy: { conversation: { updatedAt: 'desc' } },
      include: {
        conversation: {
          include: {
            participants: {
              include: { user: { select: { id: true, name: true, email: true, jobTitle: true, active: true } } },
            },
            messages: {
              orderBy: { createdAt: 'desc' },
              take: 1,
              include: { sender: { select: { id: true, name: true } } },
            },
          },
        },
      },
    });

    return memberships.filter(({ conversation }: any) => conversation.companyId === user.companyId).map(({ conversation, lastReadAt }: any) => {
      const peer = conversation.participants.find((participant: any) => participant.userId !== user.id)?.user ?? null;
      const lastMessage = conversation.messages[0] ?? null;
      return {
        id: conversation.id,
        name: conversation.name,
        type: conversation.type,
        description: conversation.description,
        visibility: conversation.visibility,
        peer: conversation.type === 'DIRECT' ? peer : null,
        participants: conversation.participants.map((participant: any) => participant.user),
        updatedAt: conversation.updatedAt,
        lastMessage,
        unread: !!lastMessage &&
          lastMessage.senderId !== user.id &&
          (!lastReadAt || lastMessage.createdAt > lastReadAt),
      };
    });
  }

  async createConversation(user: AuthUser, targetUserId: string) {
    if (targetUserId === user.id) throw new BadRequestException('Não é possível iniciar uma conversa consigo mesmo');

    const target = await this.db.user.findFirst({
      where: { id: targetUserId, companyId: user.companyId, active: true },
      select: { id: true, name: true, email: true, jobTitle: true, active: true },
    });
    if (!target) throw new NotFoundException('Colaborador não encontrado');

    const existingRows = await this.db.conversation.findMany({
      where: { companyId: user.companyId, type: 'DIRECT' },
      include: {
        participants: { include: { user: { select: { id: true, name: true, email: true, jobTitle: true, active: true } } } },
        messages: { orderBy: { createdAt: 'desc' }, take: 1, include: { sender: { select: { id: true, name: true } } } },
      },
    });
    const existing = existingRows.find((conversation: any) => conversation.participants.some((participant: any) => participant.userId === user.id) && conversation.participants.some((participant: any) => participant.userId === targetUserId));

    if (existing) {
      const peer = existing.participants.find((participant: any) => participant.userId !== user.id)?.user ?? target;
      return {
        id: existing.id,
        name: existing.name,
        type: existing.type,
        peer,
        participants: existing.participants.map((participant: any) => participant.user),
        updatedAt: existing.updatedAt,
        lastMessage: existing.messages[0] ?? null,
        unread: false,
      };
    }

    const conversation = await this.db.conversation.create({
      data: {
        companyId: user.companyId,
        type: 'DIRECT',
        participants: { create: [{ userId: user.id }, { userId: targetUserId }] },
      },
      include: {
        participants: { include: { user: { select: { id: true, name: true, email: true, jobTitle: true, active: true } } } },
      },
    });

    return {
      id: conversation.id,
      name: null,
      type: conversation.type,
      peer: target,
      participants: conversation.participants.map((participant: any) => participant.user),
      updatedAt: conversation.updatedAt,
      lastMessage: null,
      unread: false,
    };
  }

  async createGroupConversation(user: AuthUser, dto: CreateGroupConversationDto) {
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('Informe um nome para o grupo');

    const participantIds = dto.participantIds.filter((id) => id !== user.id);
    if (participantIds.length < 2) {
      throw new BadRequestException('Um grupo precisa de pelo menos duas outras pessoas');
    }

    const participants = await this.db.user.findMany({
      where: {
        id: { in: participantIds },
        companyId: user.companyId,
        active: true,
      },
      select: { id: true },
    });
    if (participants.length !== participantIds.length) {
      throw new BadRequestException('Um ou mais participantes são inválidos');
    }

    const conversation = await this.db.conversation.create({
      data: {
        companyId: user.companyId,
        type: 'GROUP',
        name,
        participants: {
          create: [user.id, ...participantIds].map((userId) => ({ userId })),
        },
      },
      include: {
        participants: {
          include: {
            user: {
              select: { id: true, name: true, email: true, jobTitle: true, active: true },
            },
          },
        },
      },
    });

    return {
      id: conversation.id,
      name: conversation.name,
      type: conversation.type,
      peer: null,
      participants: conversation.participants.map((participant: any) => participant.user),
      updatedAt: conversation.updatedAt,
      lastMessage: null,
      unread: false,
    };
  }

  private async requireMembership(user: AuthUser, conversationId: string) {
    const membership = await this.db.conversationParticipant.findFirst({
      where: {
        conversationId,
        userId: user.id,
        conversation: { companyId: user.companyId },
      },
    });
    if (!membership) throw new ForbiddenException('Você não participa desta conversa');
  }

  async prepareAttachment(user: AuthUser, conversationId: string, input: PrepareChatAttachmentDto) {
    await this.requireMembership(user, conversationId);
    const extension = CHAT_FILE_TYPES[input.mimeType];
    if (!extension || input.fileSize < 1 || input.fileSize > 20 * 1024 * 1024) throw new BadRequestException('Tipo ou tamanho de arquivo não permitido');
    const id = randomUUID();
    const objectPath = `${user.companyId}/${conversationId}/${id}.${extension}`;
    await this.db.chatAttachment.create({ data: { id, companyId: user.companyId, conversationId, uploadedById: user.id, objectPath, fileName: input.fileName.trim(), mimeType: input.mimeType, fileSize: input.fileSize, confirmedAt: null } });
    const { data, error } = await this.db.adminClient.storage.from(CHAT_BUCKET).createSignedUploadUrl(objectPath, { upsert: false });
    if (error) {
      await this.db.chatAttachment.deleteMany({ where: { id, companyId: user.companyId } });
      throw new BadRequestException(`Não foi possível preparar o anexo: ${error.message}`);
    }
    return { id, signedUrl: data.signedUrl, publishableKey: this.config.get<string>('SUPABASE_PUBLISHABLE_KEY') };
  }

  async confirmAttachment(user: AuthUser, conversationId: string, attachmentId: string) {
    await this.requireMembership(user, conversationId);
    const attachment = await this.db.chatAttachment.findFirst({ where: { id: attachmentId, companyId: user.companyId, conversationId, uploadedById: user.id, messageId: null }, select: { id: true, objectPath: true, fileName: true, fileSize: true } });
    if (!attachment) throw new NotFoundException('Anexo não encontrado');
    const folder = `${user.companyId}/${conversationId}`;
    const objectName = attachment.objectPath.slice(folder.length + 1);
    const { data: objects, error } = await this.db.adminClient.storage.from(CHAT_BUCKET).list(folder, { search: objectName, limit: 5 });
    if (error) throw new BadRequestException(`Não foi possível verificar o anexo: ${error.message}`);
    const uploaded = objects?.find((object) => object.name === objectName);
    if (!uploaded || Number(uploaded.metadata?.size) !== attachment.fileSize) throw new BadRequestException('O arquivo enviado não corresponde ao tamanho informado');
    await this.db.chatAttachment.update({ where: { id: attachmentId, companyId: user.companyId, conversationId }, data: { confirmedAt: new Date() } });
    await this.audit.log({ companyId: user.companyId, actorId: user.id, action: 'chat.attachment.uploaded', entity: 'ChatAttachment', entityId: attachmentId, metadata: { fileSize: attachment.fileSize } });
    return { id: attachmentId, uploaded: true };
  }

  async downloadAttachment(user: AuthUser, conversationId: string, attachmentId: string) {
    await this.requireMembership(user, conversationId);
    const attachment = await this.db.chatAttachment.findFirst({ where: { id: attachmentId, companyId: user.companyId, conversationId, confirmedAt: { not: null } } });
    if (!attachment) throw new NotFoundException('Anexo não encontrado');
    const { data, error } = await this.db.adminClient.storage.from(CHAT_BUCKET).createSignedUrl(attachment.objectPath, 60, { download: attachment.fileName });
    if (error || !data) throw new NotFoundException('Arquivo indisponível');
    await this.audit.log({ companyId: user.companyId, actorId: user.id, action: 'chat.attachment.downloaded', entity: 'ChatAttachment', entityId: attachmentId, metadata: {} });
    return { url: data.signedUrl, expiresInSeconds: 60 };
  }

  async discardAttachment(user: AuthUser, conversationId: string, attachmentId: string) {
    await this.requireMembership(user, conversationId);
    const attachment = await this.db.chatAttachment.findFirst({ where: { id: attachmentId, companyId: user.companyId, conversationId, uploadedById: user.id, messageId: null }, select: { id: true, objectPath: true } });
    if (!attachment) return { id: attachmentId, discarded: false };
    const { error } = await this.db.adminClient.storage.from(CHAT_BUCKET).remove([attachment.objectPath]);
    if (error) throw new BadRequestException(`Não foi possível remover o arquivo temporário: ${error.message}`);
    await this.db.chatAttachment.deleteMany({ where: { id: attachmentId, companyId: user.companyId, conversationId, uploadedById: user.id, messageId: null } });
    return { id: attachmentId, discarded: true };
  }

  async listMessages(
    user: AuthUser,
    conversationId: string,
    query: ListMessagesQueryDto,
  ) {
    await this.requireMembership(user, conversationId);
    const limit = query.limit ?? 50;
    if (query.before) {
      const cursor = await this.db.chatMessage.findFirst({
        where: { id: query.before, conversationId },
        select: { id: true },
      });
      if (!cursor) throw new BadRequestException('Cursor de mensagem inválido');
    }

    const page = await this.db.chatMessage.findMany({
      where: { conversationId },
      ...(query.before ? { cursor: { id: query.before }, skip: 1 } : {}),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: { sender: { select: { id: true, name: true } }, reactions: { select: { userId: true, emoji: true } }, attachments: { where: { confirmedAt: { not: null } }, select: { id: true, fileName: true, mimeType: true, fileSize: true } } },
    });
    const hasMore = page.length > limit;

    return {
      items: page.slice(0, limit).reverse(),
      hasMore,
    };
  }

  async sendMessage(user: AuthUser, conversationId: string, body: string, parentMessageId?: string, attachmentIds: string[] = []) {
    await this.requireMembership(user, conversationId);
    const text = body.trim();
    if (!text && !attachmentIds.length) throw new BadRequestException('Escreva uma mensagem ou anexe um arquivo');
    if (attachmentIds.length > 10) throw new BadRequestException('Você pode anexar até 10 arquivos por mensagem');
    if (attachmentIds.length) {
      const attachments = await this.db.chatAttachment.findMany({ where: { id: { in: attachmentIds }, companyId: user.companyId, conversationId, uploadedById: user.id, messageId: null, confirmedAt: { not: null } }, select: { id: true } });
      if (attachments.length !== new Set(attachmentIds).size) throw new ConflictException('Um ou mais anexos não estão prontos para esta conversa');
    }
    if (parentMessageId) {
      const parent = await this.db.chatMessage.findFirst({ where: { id: parentMessageId, conversationId }, select: { id: true } });
      if (!parent) throw new BadRequestException('A resposta precisa apontar para uma mensagem da conversa');
    }
    return this.db.$transaction(async (tx) => {
      const created = await tx.chatMessage.create({
        data: { conversationId, senderId: user.id, body: text, parentMessageId: parentMessageId ?? null },
        include: { sender: { select: { id: true, name: true } } },
      });
      if (attachmentIds.length) await tx.chatAttachment.updateMany({ where: { id: { in: attachmentIds }, companyId: user.companyId, conversationId, uploadedById: user.id, messageId: null }, data: { messageId: created.id } });
      await tx.conversation.update({
        where: { id: conversationId },
        data: { updatedAt: new Date() },
      });
      return created;
    });
  }

  async markRead(user: AuthUser, conversationId: string) {
    await this.requireMembership(user, conversationId);
    return this.db.conversationParticipant.update({
      where: { conversationId_userId: { conversationId, userId: user.id } },
      data: { lastReadAt: new Date() },
      select: { lastReadAt: true },
    });
  }

  async toggleReaction(user: AuthUser, conversationId: string, messageId: string, emoji: string) {
    await this.requireMembership(user, conversationId);
    const message = await this.db.chatMessage.findFirst({ where: { id: messageId, conversationId }, select: { id: true } });
    if (!message) throw new NotFoundException('Mensagem não encontrada');
    const existing = await this.db.chatMessageReaction.findFirst({ where: { messageId, userId: user.id, emoji }, select: { messageId: true } });
    if (existing) {
      await this.db.chatMessageReaction.deleteMany({ where: { messageId, userId: user.id, emoji } });
      return { emoji, active: false };
    }
    try { await this.db.chatMessageReaction.create({ data: { messageId, userId: user.id, emoji } }); }
    catch (error) { if ((error as { code?: string }).code !== 'P2002') throw error; }
    return { emoji, active: true };
  }

  async pinMessage(user: AuthUser, conversationId: string, messageId: string, pinned: boolean) {
    await this.requireMembership(user, conversationId);
    const message = await this.db.chatMessage.findFirst({ where: { id: messageId, conversationId }, select: { id: true } });
    if (!message) throw new NotFoundException('Mensagem não encontrada');
    return this.db.chatMessage.update({
      where: { id: messageId, conversationId },
      data: { pinnedAt: pinned ? new Date() : null, pinnedById: pinned ? user.id : null },
      select: { id: true, pinnedAt: true, pinnedById: true },
    });
  }

  async pinnedMessages(user: AuthUser, conversationId: string) {
    await this.requireMembership(user, conversationId);
    return this.db.chatMessage.findMany({ where: { conversationId, pinnedAt: { not: null } }, orderBy: { pinnedAt: 'desc' }, take: 50, include: { sender: { select: { id: true, name: true } } } });
  }
}
