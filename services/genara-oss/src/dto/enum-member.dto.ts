import { IsString, ValidateIf } from 'class-validator';


export class EnumMember {
  @IsString()
  name: string;
  value: unknown;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
}