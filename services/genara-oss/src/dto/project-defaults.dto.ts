import { IsString } from 'class-validator';


export class ProjectDefaults {
  @IsString()
  folderRoot: string;
}