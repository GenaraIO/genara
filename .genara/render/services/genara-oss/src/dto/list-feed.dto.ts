import { IsString, IsOptional, IsNumber } from 'class-validator';


export class ListFeed {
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
  @IsNumber()
  @IsOptional()
  limit?: number;
}