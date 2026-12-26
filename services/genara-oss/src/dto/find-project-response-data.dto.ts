import { IsString, ValidateIf } from 'class-validator';


export class FindProjectResponseData {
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
  architecture: string;
  @IsString()
  createdAt: string;
  @IsString()
  updatedAt: string;
}