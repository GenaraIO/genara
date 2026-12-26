import { IsString, ValidateIf } from 'class-validator';


export class CreateProjectRequest {
  @IsString()
  name: string;
  @IsString()
  slug: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  architecture?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  template?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  organizationId?: string;
}