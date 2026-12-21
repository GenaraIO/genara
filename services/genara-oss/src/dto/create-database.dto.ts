import { IsString, IsOptional } from 'class-validator';


export class CreateDatabase {
  @IsString()
  name: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  @IsOptional()
  kind?: string;
  @IsString()
  @IsOptional()
  engine?: string;
  @IsString()
  @IsOptional()
  validation?: string;
}