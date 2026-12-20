import { IsString, IsNumber, IsOptional } from 'class-validator';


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
  @IsOptional()
  actorId?: string;
  @IsString()
  @IsOptional()
  personalAccessToken?: string;
  @IsString()
  createdAt: string;
  @IsOptional()
  state?: unknown;
}