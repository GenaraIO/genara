import { IsString, IsOptional } from 'class-validator';


export class UpdateDatabase {
  @IsString()
  @IsOptional()
  name?: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  @IsOptional()
  validation?: string;
}