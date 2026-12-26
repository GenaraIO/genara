import { IsString, ValidateIf, IsNumber } from 'class-validator';


export class RecordHistory {
  @IsString()
  projectId: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  actorId?: string;
  @IsString()
  entityType: string;
  @IsString()
  entityId: string;
  @IsString()
  action: string;
  @ValidateIf((_object, value) => value !== undefined)
  state?: unknown;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  entityName?: string;
  @IsNumber()
  @ValidateIf((_object, value) => value !== undefined)
  revertedToVersion?: number;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  correlationId?: string;
}