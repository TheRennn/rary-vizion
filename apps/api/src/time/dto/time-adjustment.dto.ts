import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

export class ProposedTimeEntryDto {
  @IsIn(['CLOCK_IN', 'BREAK_START', 'BREAK_END', 'CLOCK_OUT'])
  type!: string;

  @IsISO8601()
  recordedAt!: string;

  @IsOptional() @IsString() @MaxLength(300)
  note?: string;

  @IsOptional() @IsUUID()
  replacesEntryId?: string;
}

export class CreateTimeAdjustmentDto {
  @IsString() @MinLength(5) @MaxLength(1000)
  reason!: string;

  @IsString() @IsISO8601({ strict: true, strictSeparator: true })
  requestDate!: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(-840) @Max(840)
  timezoneOffsetMinutes = 0;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(8) @ArrayUnique((entry: ProposedTimeEntryDto) => entry.replacesEntryId ?? `${entry.type}:${entry.recordedAt}`)
  @ValidateNested({ each: true }) @Type(() => ProposedTimeEntryDto)
  entries!: ProposedTimeEntryDto[];
}

export class DecideTimeAdjustmentDto {
  @IsIn(['APPROVED', 'REJECTED'])
  status!: 'APPROVED' | 'REJECTED';

  @IsOptional() @IsString() @MaxLength(500)
  decisionNote?: string;
}
