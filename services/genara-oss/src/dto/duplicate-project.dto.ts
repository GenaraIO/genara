import { IsBoolean, ValidateIf, IsString } from 'class-validator';


export class DuplicateProject {
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  flows?: boolean;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  name?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  slug?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  variables?: string;
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  repository?: boolean;
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  members?: boolean;
}