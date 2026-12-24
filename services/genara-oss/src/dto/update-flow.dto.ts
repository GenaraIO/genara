import { IsString, IsOptional } from 'class-validator';


export class UpdateFlow {
  @IsString()
  @IsOptional()
  name?: string;
  @IsString()
  @IsOptional()
  description?: string;
}