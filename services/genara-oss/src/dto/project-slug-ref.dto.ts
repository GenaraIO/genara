import { IsString } from 'class-validator';


export class ProjectSlugRef {
  @IsString()
  projectId: string;
  @IsString()
  slug: string;
}