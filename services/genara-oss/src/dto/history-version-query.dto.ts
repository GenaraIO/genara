import { IsString, IsInt } from 'class-validator';


export class HistoryVersionQuery {
  @IsString()
  projectId: string;
  @IsString()
  entityType: string;
  @IsString()
  entityId: string;
  @IsInt()
  version: number;
}