import { IsString, IsNumber, ValidateIf } from 'class-validator';


export class HistoryListFeedResponse {
  @IsString()
  id: string;
  @IsString()
  projectId: string;
  @IsString()
  entityType: string;
  @IsString()
  entityId: string;
  @IsString()
  entityName: string;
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
  description: string;
  @ValidateIf((_object, value) => value !== undefined)
  diff?: unknown;
  @IsNumber()
  @ValidateIf((_object, value) => value !== undefined)
  revertedToVersion?: number;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  correlationId?: string;
  @IsString()
  createdAt: string;
}