import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { AuthUser } from '../common/auth-user';
import { CurrentUser, RequirePermission } from '../common/decorators';
import { ChatService } from './chat.service';
import {
  CreateConversationDto,
  CreateChannelDto,
  CreateGroupConversationDto,
  ListMessagesQueryDto,
  SearchMessagesQueryDto,
  SendMessageDto,
  MessageReactionDto,
  PinMessageDto,
  PrepareChatAttachmentDto,
} from './dto/chat.dto';
import { MinRole } from '../common/decorators';
import { Role } from '../common/domain-types';

@Controller('chat')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get('search')
  @RequirePermission('chat', 'view')
  search(@CurrentUser() user: AuthUser, @Query() query: SearchMessagesQueryDto) {
    return this.chat.searchMessages(user, query);
  }

  @Get('conversations')
  @RequirePermission('chat', 'view')
  conversations(@CurrentUser() user: AuthUser) {
    return this.chat.listConversations(user);
  }

  @Get('channels')
  @RequirePermission('chat', 'view')
  channels(@CurrentUser() user: AuthUser) { return this.chat.listChannels(user); }

  @Post('channels')
  @RequirePermission('chat', 'create')
  createChannel(@CurrentUser() user: AuthUser, @Body() dto: CreateChannelDto) { return this.chat.createChannel(user, dto); }

  @Post('channels/:id/join')
  @RequirePermission('chat', 'view')
  joinChannel(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.chat.joinChannel(user, id); }

  @Post('conversations')
  @RequirePermission('chat', 'create')
  createConversation(@CurrentUser() user: AuthUser, @Body() dto: CreateConversationDto) {
    return this.chat.createConversation(user, dto.targetUserId);
  }

  @Post('conversations/groups')
  @RequirePermission('chat', 'create')
  createGroupConversation(@CurrentUser() user: AuthUser, @Body() dto: CreateGroupConversationDto) {
    return this.chat.createGroupConversation(user, dto);
  }

  @Get('conversations/:id/messages')
  @RequirePermission('chat', 'view')
  messages(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query() query: ListMessagesQueryDto,
  ) {
    return this.chat.listMessages(user, id, query);
  }

  @Post('conversations/:id/attachments/upload')
  @RequirePermission('chat', 'create')
  prepareAttachment(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: PrepareChatAttachmentDto) {
    return this.chat.prepareAttachment(user, id, dto);
  }

  @Post('conversations/:id/attachments/:attachmentId/confirm')
  @RequirePermission('chat', 'create')
  confirmAttachment(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('attachmentId') attachmentId: string) {
    return this.chat.confirmAttachment(user, id, attachmentId);
  }

  @Get('conversations/:id/attachments/:attachmentId/download')
  @RequirePermission('chat', 'view')
  downloadAttachment(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('attachmentId') attachmentId: string) {
    return this.chat.downloadAttachment(user, id, attachmentId);
  }

  @Delete('conversations/:id/attachments/:attachmentId')
  @RequirePermission('chat', 'create')
  discardAttachment(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('attachmentId') attachmentId: string) {
    return this.chat.discardAttachment(user, id, attachmentId);
  }

  @Get('conversations/:id/pinned')
  @RequirePermission('chat', 'view')
  pinned(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.chat.pinnedMessages(user, id); }

  @Post('conversations/:id/messages')
  @RequirePermission('chat', 'create')
  send(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SendMessageDto) {
    return this.chat.sendMessage(user, id, dto.body, dto.parentMessageId, dto.attachmentIds);
  }

  @Post('conversations/:id/messages/:messageId/reactions')
  @RequirePermission('chat', 'create')
  react(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('messageId') messageId: string, @Body() dto: MessageReactionDto) { return this.chat.toggleReaction(user, id, messageId, dto.emoji); }

  @Patch('conversations/:id/messages/:messageId/pin')
  @MinRole(Role.TEAM_LEADER)
  @RequirePermission('chat', 'edit')
  pin(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('messageId') messageId: string, @Body() dto: PinMessageDto) { return this.chat.pinMessage(user, id, messageId, dto.pinned); }

  @Patch('conversations/:id/read')
  @RequirePermission('chat', 'view')
  markRead(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.chat.markRead(user, id);
  }
}
