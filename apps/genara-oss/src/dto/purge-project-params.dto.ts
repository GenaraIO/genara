import { IsString } from 'class-validator';


export class PurgeProjectParams {
  @IsString()
  projectId: string;
}