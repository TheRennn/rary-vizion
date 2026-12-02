import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import { AuthUser } from '../common/auth-user';
import { CurrentUser, RequirePermission } from '../common/decorators';
import { ConfirmDocumentUploadDto, PrepareDocumentUploadDto } from './documents.dto';
import { DocumentsService } from './documents.service';

@Controller('documents')
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Get()
  @RequirePermission('documents', 'view')
  list(@CurrentUser() user: AuthUser, @Query('search') search?: string) { return this.documents.list(user, search); }

  @Post('upload')
  @RequirePermission('documents', 'create')
  prepare(@CurrentUser() user: AuthUser, @Body() body: PrepareDocumentUploadDto) { return this.documents.prepare(user, body); }

  @Post('confirm')
  @RequirePermission('documents', 'create')
  confirm(@CurrentUser() user: AuthUser, @Body() body: ConfirmDocumentUploadDto) { return this.documents.confirm(user, body); }

  @Get(':id/download')
  @RequirePermission('documents', 'view')
  download(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.documents.download(user, id); }

  @Delete(':id')
  @RequirePermission('documents', 'delete')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.documents.remove(user, id); }
}
