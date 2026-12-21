import { IsString } from 'class-validator';


export class HistoryVersionsQuery {
  @IsString()
  projectId: string;
  @IsString()
  entityType: string;
  @IsString()
  entityId: string;
}