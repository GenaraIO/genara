import { IsString, IsBoolean, IsOptional } from 'class-validator';


export class UpsertAccessEntry {
  @IsString()
  endpointId: string;
  @IsString()
  actorType: string;
  @IsString()
  actorRef: string;
  @IsBoolean()
  allowed: boolean;
  @IsString()
  @IsOptional()
  description?: string;
}