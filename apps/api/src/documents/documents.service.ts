import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { AuthUser } from '../common/auth-user';
import { AuditService } from '../audit/audit.service';
import { SupabaseDataService } from '../supabase/supabase.service';

const BUCKET = 'rary-documents';
const MAX_BYTES = 20 * 1024 * 1024;
const TYPES: Record<string, string> = {
  'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'text/plain': 'txt', 'text/csv': 'csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
};

@Injectable()
export class DocumentsService {
  constructor(private readonly db: SupabaseDataService, private readonly audit: AuditService, private readonly config: ConfigService) {}

  async prepare(user: AuthUser, input: { title: string; mimeType: string; fileSize: number }) {
    const ext = TYPES[input.mimeType];
    if (!ext) throw new BadRequestException('Tipo de arquivo não permitido');
    if (input.fileSize < 1 || input.fileSize > MAX_BYTES) throw new BadRequestException('O arquivo deve ter até 20 MB');
    const id = randomUUID();
    const objectPath = `${user.companyId}/${id}.${ext}`;
    const { data, error } = await this.db.adminClient.storage.from(BUCKET).createSignedUploadUrl(objectPath, { upsert: false });
    if (error) throw new BadRequestException(`Não foi possível preparar o envio: ${error.message}`);
    return { uploadId: id, objectPath, signedUrl: data.signedUrl, publishableKey: this.config.get<string>('SUPABASE_PUBLISHABLE_KEY') };
  }

  async confirm(user: AuthUser, input: { uploadId: string; title: string; mimeType: string; fileSize: number }) {
    const ext = TYPES[input.mimeType];
    if (!ext || input.fileSize < 1 || input.fileSize > MAX_BYTES) throw new BadRequestException('Metadados de arquivo inválidos');
    const objectPath = `${user.companyId}/${input.uploadId}.${ext}`;
    const { data: stored, error: storageError } = await this.db.adminClient.storage.from(BUCKET).list(user.companyId, { search: `${input.uploadId}.${ext}`, limit: 5 });
    if (storageError) throw new BadRequestException(`Não foi possível verificar o arquivo enviado: ${storageError.message}`);
    const uploadedObject = stored?.find((object) => object.name === `${input.uploadId}.${ext}`);
    if (!uploadedObject) throw new BadRequestException('O arquivo ainda não foi enviado');
    const actualSize = Number(uploadedObject.metadata?.size);
    if (!Number.isFinite(actualSize) || actualSize !== input.fileSize) throw new BadRequestException('O tamanho do arquivo enviado não corresponde ao informado');
    try {
      const document = await this.db.document.create({ data: { id: input.uploadId, companyId: user.companyId, uploadedById: user.id, objectPath, title: input.title.trim(), mimeType: input.mimeType, fileSize: input.fileSize } });
      await this.audit.log({ companyId: user.companyId, actorId: user.id, action: 'document.uploaded', entity: 'Document', entityId: document.id, metadata: { mimeType: document.mimeType, fileSize: document.fileSize } });
      return document;
    } catch (error) {
      await this.db.adminClient.storage.from(BUCKET).remove([objectPath]);
      throw error;
    }
  }

  list(user: AuthUser, search = '') {
    const where: Record<string, unknown> = { companyId: user.companyId };
    if (search.trim()) where.title = { contains: search.trim().slice(0, 100) };
    return this.db.document.findMany({ where, orderBy: { createdAt: 'desc' }, take: 200, select: { id: true, title: true, mimeType: true, fileSize: true, uploadedById: true, createdAt: true } });
  }

  async download(user: AuthUser, id: string) {
    const document = await this.db.document.findFirst({ where: { id, companyId: user.companyId } });
    if (!document) throw new NotFoundException('Documento não encontrado');
    const { data, error } = await this.db.adminClient.storage.from(BUCKET).createSignedUrl(document.objectPath, 60, { download: document.title });
    if (error || !data) throw new NotFoundException('Arquivo indisponível');
    await this.audit.log({ companyId: user.companyId, actorId: user.id, action: 'document.downloaded', entity: 'Document', entityId: document.id, metadata: { mimeType: document.mimeType } });
    return { url: data.signedUrl, expiresInSeconds: 60 };
  }

  async remove(user: AuthUser, id: string) {
    const document = await this.db.document.findFirst({ where: { id, companyId: user.companyId } });
    if (!document) throw new NotFoundException('Documento não encontrado');
    const { error } = await this.db.adminClient.storage.from(BUCKET).remove([document.objectPath]);
    if (error) throw new BadRequestException(`Não foi possível excluir o arquivo: ${error.message}`);
    await this.db.document.deleteMany({ where: { id, companyId: user.companyId } });
    await this.audit.log({ companyId: user.companyId, actorId: user.id, action: 'document.deleted', entity: 'Document', entityId: document.id, metadata: { mimeType: document.mimeType } });
    return { id, deleted: true };
  }
}
