import { IsString } from 'class-validator';


export class ChangeProjectSlug {
  @IsString()
  slug: string;
}