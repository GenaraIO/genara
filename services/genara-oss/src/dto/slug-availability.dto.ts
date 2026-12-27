import { IsBoolean } from 'class-validator';


export class SlugAvailability {
  @IsBoolean()
  available: boolean;
}