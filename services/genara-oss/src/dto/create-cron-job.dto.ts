import { IsString, ValidateIf } from 'class-validator';


export class CreateCronJob {
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString()
  schedule: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  timezone?: string;
}