import { IsString, IsOptional } from 'class-validator';


export class UpdateWorkflow {
  @IsString()
  @IsOptional()
  name?: string;
  @IsString()
  @IsOptional()
  description?: string;
}