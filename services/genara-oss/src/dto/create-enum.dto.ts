import { IsString, ValidateIf, IsArray, IsObject, ValidateNested } from 'class-validator';
import { EnumMember } from './enum-member.dto';
import { Type } from 'class-transformer';


export class CreateEnum {
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString()
  kind: string;
  @Type(() => EnumMember)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  members: EnumMember[];
}