import { IsString, IsOptional, IsArray } from 'class-validator';


export class UpdateProjectRequest {
  @IsString()
  @IsOptional()
  name?: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  @IsArray()
  @IsOptional()
  tags?: string[];
}