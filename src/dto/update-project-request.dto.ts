import { IsString, IsOptional } from 'class-validator';


export class UpdateProjectRequest {
  @IsString()
  @IsOptional()
  name?: string;
  @IsString()
  @IsOptional()
  slug?: string;
  @IsString()
  @IsOptional()
  description?: string;
}