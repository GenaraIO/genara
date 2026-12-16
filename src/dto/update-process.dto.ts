import { IsString, IsOptional } from 'class-validator';


export class UpdateProcess {
  @IsString()
  @IsOptional()
  name?: string;
  @IsString()
  @IsOptional()
  description?: string;
}