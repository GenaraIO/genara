import { IsNumber, IsString, ValidateIf, IsBoolean } from 'class-validator';


export class RecordHistoryResult {
  @IsNumber()
  version: number;
  @IsString()
  entityName: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  feedEntryId?: string;
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  skipped?: boolean;
}