import { IsString, IsOptional, IsBoolean } from 'class-validator';


export class ProjectUpsertEntryResponse {
  @IsString()
  id: string;
  @IsString()
  projectId: string;
  @IsString()
  description: string;
  @IsString()
  createdAt: string;
  @IsString()
  updatedAt: string;
  @IsString()
  @IsOptional()
  serviceId?: string;
  @IsString()
  endpointId: string;
  @IsString()
  actorType: string;
  @IsString()
  actorRef: string;
  @IsBoolean()
  allowed: boolean;
}