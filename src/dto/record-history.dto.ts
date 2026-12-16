import { IsString, IsOptional, IsNumber } from 'class-validator';


export class RecordHistory {
  @IsString()
  projectId: string;
  @IsString()
  @IsOptional()
  actorId?: string;
  @IsString()
  entityType: string;
  @IsString()
  entityId: string;
  @IsString()
  action: string;
  @IsOptional()
  state?: unknown;
  @IsString()
  @IsOptional()
  entityName?: string;
  @IsNumber()
  @IsOptional()
  revertedToVersion?: number;
  @IsString()
  @IsOptional()
  correlationId?: string;
}