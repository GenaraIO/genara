import { IsString, ValidateIf, IsArray, IsObject, ValidateNested } from 'class-validator';
import { EnumMember } from './enum-member.dto';
import { Type } from 'class-transformer';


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
  @Type(() => EnumMember)
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  members?: EnumMember[];
}