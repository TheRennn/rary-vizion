import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateConversationDto {
  @IsUUID()
  targetUserId!: string;
}

export class CreateGroupConversationDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  @IsArray()
  @ArrayUnique()
  @ArrayMinSize(2)
  @ArrayMaxSize(30)
  @IsUUID('4', { each: true })
  participantIds!: string[];
}

export class CreateChannelDto {
  @IsString() @MinLength(1) @MaxLength(80)
  name!: string;

  @IsOptional() @IsString() @MaxLength(500)
  description?: string;

  @IsIn(['PUBLIC', 'PRIVATE'])
  visibility!: 'PUBLIC' | 'PRIVATE';

  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(100) @IsUUID('4', { each: true })
  memberIds: string[] = [];
}

export class SendMessageDto {
  @IsOptional() @IsString()
  @MaxLength(4000)
  body = '';

  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(10) @IsUUID('4', { each: true })
  attachmentIds: string[] = [];

  @IsOptional() @IsUUID()
  parentMessageId?: string;
}

export class PrepareChatAttachmentDto {
  @IsString() @MinLength(1) @MaxLength(180)
  fileName!: string;

  @IsString() @MaxLength(120)
  mimeType!: string;

  @Type(() => Number) @IsInt() @Min(1) @Max(20971520)
  fileSize!: number;
}

export class MessageReactionDto {
  @IsIn(['👍', '❤️', '😂', '🎉', '👀'])
  emoji!: string;
}

export class PinMessageDto {
  @IsBoolean()
  pinned!: boolean;
}

export class ListMessagesQueryDto {
  @IsOptional()
  @IsUUID()
  before?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 50;
}

export class SearchMessagesQueryDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  q!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit = 20;
}
