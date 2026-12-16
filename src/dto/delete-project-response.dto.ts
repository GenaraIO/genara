import { IsBoolean, IsString, IsOptional } from 'class-validator';


export class DeleteProjectResponse {
  @IsBoolean()
  success: boolean;
  @IsString()
  @IsOptional()
  message?: string;
}