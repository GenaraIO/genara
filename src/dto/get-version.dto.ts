import { IsString, IsNumber } from 'class-validator';


export class GetVersion {
  @IsString()
  projectId: string;
  @IsString()
  entityType: string;
  @IsString()
  entityId: string;
  @IsNumber()
  version: number;
}