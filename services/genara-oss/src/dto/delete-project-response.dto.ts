import { IsBoolean, IsString, ValidateIf } from 'class-validator';


export class DeleteProjectResponse {
  @IsBoolean()
  success: boolean;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  message?: string;
}