import { IsNumber, IsString, IsOptional, IsBoolean } from 'class-validator';


export class RecordHistoryResult {
  @IsNumber()
  version: number;
  @IsString()
  entityName: string;
  @IsString()
  @IsOptional()
  feedEntryId?: string;
  @IsBoolean()
  @IsOptional()
  skipped?: boolean;
}