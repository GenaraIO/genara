import { IsString, ValidateIf, IsBoolean } from 'class-validator';
import { Transform } from 'class-transformer';


export class SearchQuery {
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  q?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  scope?: string;
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  excludeDescription?: boolean;
}