import { IsString } from 'class-validator';


export class ProjectRef {
  @IsString()
  projectId: string;
}