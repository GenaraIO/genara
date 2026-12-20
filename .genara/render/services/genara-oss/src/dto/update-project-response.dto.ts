import { IsString, IsOptional } from 'class-validator';


export class UpdateProjectResponse {
  @IsString()
  id: string;
  @IsString()
  name: string;
  @IsString()
  slug: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  userId: string;
  @IsString()
  createdAt: string;
  @IsString()
  updatedAt: string;
}