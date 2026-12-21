import { IsString, IsOptional, IsInt } from 'class-validator';


export class HistoryFeedQuery {
  @IsString()
  projectId: string;
  @IsString()
  @IsOptional()
  entityType?: string;
  @IsString()
  @IsOptional()
  entityId?: string;
  @IsString()
  @IsOptional()
  actorId?: string;
  @IsInt()
  @IsOptional()
  limit?: number;
}