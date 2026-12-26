import { IsString, ValidateIf, IsBoolean } from 'class-validator';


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
  @ValidateIf((_object, value) => value !== undefined)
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