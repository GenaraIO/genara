import { IsString, IsOptional } from 'class-validator';


export class UpdateExternalTool {
  @IsString()
  @IsOptional()
  name?: string;
  @IsString()
  @IsOptional()
  description?: string;
}