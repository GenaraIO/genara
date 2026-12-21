import { IsString, IsOptional, IsBoolean } from 'class-validator';


export class DuplicateProject {
  @IsString()
  @IsOptional()
  name?: string;
  @IsString()
  @IsOptional()
  slug?: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsBoolean()
  @IsOptional()
  workflows?: boolean;
  @IsString()
  @IsOptional()
  variables?: string;
  @IsBoolean()
  @IsOptional()
  repository?: boolean;
  @IsBoolean()
  @IsOptional()
  members?: boolean;
}