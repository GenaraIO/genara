import { IsString, IsNumber, ValidateIf, IsInt, IsOptional } from 'class-validator';


export class HistoryListVersionsResponse {
  @IsString()
  id: string;
  @IsString()
  projectId: string;
  @IsString()
  entityType: string;
  @IsString()
  entityId: string;
  @IsNumber()
  version: number;
  @IsString()
  action: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  actorId?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  personalAccessToken?: string;
  @IsString()
  createdAt: string;
  @ValidateIf((_object, value) => value !== undefined)
  state?: unknown;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  kind?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  entityName?: string;
  @IsInt()
  @IsOptional()
  revertedToVersion?: number | null;
  @IsString()
  @IsOptional()
  correlationId?: string | null;
  @ValidateIf((_object, value) => value !== undefined)
  delta?: unknown;
  @ValidateIf((_object, value) => value !== undefined)
  diff?: unknown;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  eventId?: string;
}