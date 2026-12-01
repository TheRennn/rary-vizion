import { IsInt, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';

export class PrepareDocumentUploadDto {
  @IsString() @MinLength(1) @MaxLength(160)
  title!: string;

  @IsString() @MaxLength(120)
  mimeType!: string;

  @IsInt() @Min(1) @Max(20 * 1024 * 1024)
  fileSize!: number;
}

export class ConfirmDocumentUploadDto extends PrepareDocumentUploadDto {
  @IsUUID('4')
  uploadId!: string;
}
