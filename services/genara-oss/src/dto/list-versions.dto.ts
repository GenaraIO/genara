import { IsString } from 'class-validator';


export class ListVersions {
  @IsString()
  projectId: string;
  @IsString()
  entityType: string;
  @IsString()
  entityId: string;
}