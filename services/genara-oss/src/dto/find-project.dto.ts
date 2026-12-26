import { IsInt, ValidateIf, Min, Max, IsString, IsBoolean } from 'class-validator';
import { Transform } from 'class-transformer';


export class FindProject {
  @Transform(({ value }) => (typeof value === 'string' && value.trim() ? Number(value) : value))
  @IsInt()
  @ValidateIf((_object, value) => value !== undefined)
  @Min(-9007199254740991)
  @Max(9007199254740991)
  page?: number;
  @Transform(({ value }) => (typeof value === 'string' && value.trim() ? Number(value) : value))
  @IsInt()
  @ValidateIf((_object, value) => value !== undefined)
  @Min(-9007199254740991)
  @Max(9007199254740991)
  limit?: number;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  search?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  sort?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  tags?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  plugins?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  namespace?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  excludeNamespaces?: string;
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  excludeDescription?: boolean;
}