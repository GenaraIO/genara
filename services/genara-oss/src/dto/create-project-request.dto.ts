import { IsString, IsOptional } from 'class-validator';


export class CreateProjectRequest {
  @IsString()
  name: string;
  @IsString()
  slug: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  @IsOptional()
  architecture?: string;
  @IsString()
  @IsOptional()
  template?: string;
  @IsString()
  @IsOptional()
  organizationId?: string;
}