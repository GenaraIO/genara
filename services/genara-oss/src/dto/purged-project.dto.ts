import { IsBoolean, IsString, ValidateIf } from 'class-validator';


export class PurgedProject {
  @IsBoolean()
  success: boolean;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  message?: string;
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  purged?: boolean;
}