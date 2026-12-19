import { IsString } from 'class-validator';


export class RestoreParams {
  @IsString()
  projectId: string;
  @IsString()
  entityType: string;
  @IsString()
  entityId: string;
}