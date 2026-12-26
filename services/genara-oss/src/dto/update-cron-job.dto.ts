import { IsString, ValidateIf } from 'class-validator';


export class UpdateCronJob {
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  name?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  schedule?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  timezone?: string;
}