import { IsString, ValidateIf, IsArray } from 'class-validator';


export class CreateProjectResponse {
  @IsString()
  architecture: string;
  @IsString()
  createdAt: string;
  @IsString()
  id: string;
  @IsString()
  name: string;
  @IsString()
  slug: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString()
  updatedAt: string;
  @IsString({ each: true })
  @IsArray()
  tags: string[];
}