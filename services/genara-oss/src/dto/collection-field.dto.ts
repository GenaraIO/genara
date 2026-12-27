import { IsString, ValidateIf, IsBoolean, IsArray, IsObject, ValidateNested, IsInt, Min, Max } from 'class-validator';
import { Type } from 'class-transformer';
import { FieldReference } from './field-reference.dto';


export class CollectionField {
  @IsString()
  name: string;
  @IsString()
  type: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  items?: string;
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  optional?: boolean;
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  enum?: string[];
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  enumId?: string;
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  enumValues?: unknown[];
  @Type(() => CollectionField)
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  fields?: CollectionField[];
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  default?: string;
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  unique?: boolean;
  @IsInt()
  @ValidateIf((_object, value) => value !== undefined)
  @Min(-9007199254740991)
  @Max(9007199254740991)
  max?: number;
  @Type(() => FieldReference)
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  reference?: FieldReference;
}