import { IsInt, ValidateIf, Min, Max, IsString, IsNumber, IsBoolean } from 'class-validator';


export class FieldConstraints {
  @IsInt()
  @ValidateIf((_object, value) => value !== undefined)
  @Min(-9007199254740991)
  @Max(9007199254740991)
  minLength?: number;
  @IsInt()
  @ValidateIf((_object, value) => value !== undefined)
  @Min(-9007199254740991)
  @Max(9007199254740991)
  maxLength?: number;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  pattern?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  startsWith?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  endsWith?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  includes?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  format?: string;
  @IsNumber()
  @ValidateIf((_object, value) => value !== undefined)
  minimum?: number;
  @IsNumber()
  @ValidateIf((_object, value) => value !== undefined)
  maximum?: number;
  @IsNumber()
  @ValidateIf((_object, value) => value !== undefined)
  exclusiveMinimum?: number;
  @IsNumber()
  @ValidateIf((_object, value) => value !== undefined)
  exclusiveMaximum?: number;
  @IsNumber()
  @ValidateIf((_object, value) => value !== undefined)
  multipleOf?: number;
  @IsInt()
  @ValidateIf((_object, value) => value !== undefined)
  @Min(-9007199254740991)
  @Max(9007199254740991)
  minItems?: number;
  @IsInt()
  @ValidateIf((_object, value) => value !== undefined)
  @Min(-9007199254740991)
  @Max(9007199254740991)
  maxItems?: number;
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  uniqueItems?: boolean;
}