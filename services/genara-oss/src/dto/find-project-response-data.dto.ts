import { IsString, ValidateIf, IsArray, IsInt } from 'class-validator';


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
  @IsString({ each: true })
  @IsArray()
  tags: string[];
  @IsInt()
  serviceCount: number;
  @IsInt()
  endpointCount: number;
  @IsString({ each: true })
  @IsArray()
  pluginIds: string[];
}