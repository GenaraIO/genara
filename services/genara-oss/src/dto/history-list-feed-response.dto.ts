import { IsString, IsNumber, IsOptional } from 'class-validator';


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
  @IsOptional()
  actorId?: string;
  @IsString()
  @IsOptional()
  personalAccessToken?: string;
  @IsString()
  description: string;
  @IsOptional()
  diff?: unknown;
  @IsNumber()
  @IsOptional()
  revertedToVersion?: number;
  @IsString()
  @IsOptional()
  correlationId?: string;
  @IsString()
  createdAt: string;
}