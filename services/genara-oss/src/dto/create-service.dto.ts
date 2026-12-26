import { IsString, ValidateIf } from 'class-validator';


export class CreateService {
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  baseUrl?: string;
}