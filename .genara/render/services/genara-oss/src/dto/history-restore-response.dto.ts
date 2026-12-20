import { IsString, IsNumber, IsOptional } from 'class-validator';


export class HistoryRestoreResponse {
  @IsString()
  entityType: string;
  @IsString()
  entityId: string;
  @IsNumber()
  restoredFromVersion: number;
  @IsNumber()
  newVersion: number;
  @IsOptional()
  state?: unknown;
}