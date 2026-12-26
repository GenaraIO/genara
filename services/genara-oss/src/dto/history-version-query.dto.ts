import { IsString, IsInt, Min, Max } from 'class-validator';
import { Transform } from 'class-transformer';


export class HistoryVersionQuery {
  @IsString()
  projectId: string;
  @IsString()
  entityType: string;
  @IsString()
  entityId: string;
  @Transform(({ value }) => (typeof value === 'string' && value.trim() ? Number(value) : value))
  @IsInt()
  @Min(-9007199254740991)
  @Max(9007199254740991)
  version: number;
}