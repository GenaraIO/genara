import { IsString, ValidateIf, IsArray, IsObject, ValidateNested, IsDate } from 'class-validator';
import { EnumMember } from './enum-member.dto';
import { Type } from 'class-transformer';


export class EnumView {
  @IsString()
  id: string;
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  description: string | null;
  @IsString()
  kind: string;
  @Type(() => EnumMember)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  members: EnumMember[];
  @Type(() => Date)
  @IsDate()
  createdAt: Date;
  @Type(() => Date)
  @IsDate()
  updatedAt: Date;
}