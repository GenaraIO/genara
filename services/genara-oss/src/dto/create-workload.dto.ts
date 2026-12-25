import { IsString, IsOptional, IsArray } from 'class-validator';


export class CreateWorkload {
  @IsString()
  name: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  @IsArray()
  serviceIds: string[];
}