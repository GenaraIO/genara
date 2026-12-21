import { IsString, IsBoolean, IsOptional } from 'class-validator';


export class SlugAvailabilityQuery {
  @IsString()
  slug: string;
  @IsBoolean()
  @IsOptional()
  excludeDescription?: boolean;
}