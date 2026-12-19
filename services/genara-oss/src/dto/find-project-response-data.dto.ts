import { IsString, IsOptional } from 'class-validator';


export class FindProjectResponseData {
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
  architecture: string;
  @IsString()
  userId: string;
  @IsString()
  createdAt: string;
  @IsString()
  updatedAt: string;
}