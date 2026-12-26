import { IsString, ValidateIf } from 'class-validator';


export class UpdateExternalTool {
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  name?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
}