import { IsString, IsBoolean, ValidateIf } from 'class-validator';
import { Transform } from 'class-transformer';


export class SlugAvailabilityQuery {
  @IsString()
  slug: string;
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  excludeDescription?: boolean;
}