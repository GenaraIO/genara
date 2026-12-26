import { IsString, ValidateIf, IsArray } from 'class-validator';


export class UpdateEnum {
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  name?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  kind?: string;
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  members?: unknown[];
}