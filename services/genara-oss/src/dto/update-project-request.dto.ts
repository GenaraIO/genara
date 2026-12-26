import { IsString, ValidateIf, IsArray } from 'class-validator';


export class UpdateProjectRequest {
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  name?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  tags?: string[];
}