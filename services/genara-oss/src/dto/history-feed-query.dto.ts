import { IsString, ValidateIf, IsInt, Min, Max } from 'class-validator';
import { Transform } from 'class-transformer';


export class HistoryFeedQuery {
  @IsString()
  projectId: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  entityType?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  entityId?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  actorId?: string;
  @Transform(({ value }) => (typeof value === 'string' && value.trim() ? Number(value) : value))
  @IsInt()
  @ValidateIf((_object, value) => value !== undefined)
  @Min(-9007199254740991)
  @Max(9007199254740991)
  limit?: number;
}