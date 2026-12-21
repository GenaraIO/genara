import { IsString, IsOptional } from 'class-validator';


export class CreateExternalTool {
  @IsString()
  name: string;
  @IsString()
  @IsOptional()
  description?: string;
}