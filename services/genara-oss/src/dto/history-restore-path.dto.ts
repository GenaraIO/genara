import { IsString } from 'class-validator';


export class HistoryRestorePath {
  @IsString()
  projectId: string;
  @IsString()
  entityType: string;
  @IsString()
  entityId: string;
}