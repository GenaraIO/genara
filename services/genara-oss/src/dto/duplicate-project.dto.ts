import { IsBoolean, IsOptional, IsString } from 'class-validator';


export class DuplicateProject {
  @IsBoolean()
  @IsOptional()
  flows?: boolean;
  @IsString()
  @IsOptional()
  name?: string;
  @IsString()
  @IsOptional()
  slug?: string;
  @IsString()
  @IsOptional()
  description?: string;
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