import { IsString, IsNumber, ValidateIf } from 'class-validator';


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
}