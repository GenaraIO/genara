import { IsString, ValidateIf, IsBoolean, IsArray } from 'class-validator';


export class UpdateVariable {
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  key?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  value?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  kind?: string;
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  appliesToFutureServices?: boolean;
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  serviceIds?: string[];
  @ValidateIf((_object, value) => value !== undefined)
  overrides?: unknown;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  fileName?: string;
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  masked?: boolean;
}