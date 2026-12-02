import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';

export class AskIntelligenceDto {
  @IsString() @MinLength(8) @MaxLength(2000)
  question!: string;

  @IsIn(['7d', '30d', '90d'])
  period: '7d' | '30d' | '90d' = '30d';
}
