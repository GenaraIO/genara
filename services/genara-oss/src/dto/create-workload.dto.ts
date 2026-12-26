import { IsString, ValidateIf, IsArray } from 'class-validator';


export class CreateWorkload {
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString({ each: true })
  @IsArray()
  serviceIds: string[];
}