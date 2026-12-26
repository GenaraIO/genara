import { IsString, ValidateIf } from 'class-validator';


export class CreateDatabase {
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  kind?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  engine?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  validation?: string;
}