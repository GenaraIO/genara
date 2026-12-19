import { IsString } from 'class-validator';


export class ContributedFile {
  @IsString()
  path: string;
  @IsString()
  content: string;
}