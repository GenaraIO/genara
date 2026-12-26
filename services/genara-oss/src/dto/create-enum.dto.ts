import { IsString, ValidateIf, IsArray } from 'class-validator';


export class CreateEnum {
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString()
  kind: string;
  @IsArray()
  members: unknown[];
}