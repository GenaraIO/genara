import { IsString, IsNumber, ValidateIf } from 'class-validator';


export class HistoryRestoreResponse {
  @IsString()
  entityType: string;
  @IsString()
  entityId: string;
  @IsNumber()
  restoredFromVersion: number;
  @IsNumber()
  newVersion: number;
  @ValidateIf((_object, value) => value !== undefined)
  state?: unknown;
}