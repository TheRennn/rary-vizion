import { IsBoolean, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class CreateAutomationDto {
  @IsString() @MinLength(1) @MaxLength(80)
  name!: string;

  @IsIn(['DAILY', 'WEEKLY'])
  frequency!: 'DAILY' | 'WEEKLY';
}

export class UpdateAutomationDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80)
  name?: string;

  @IsOptional() @IsIn(['DAILY', 'WEEKLY'])
  frequency?: 'DAILY' | 'WEEKLY';

  @IsOptional() @IsBoolean()
  active?: boolean;
}
