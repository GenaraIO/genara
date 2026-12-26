import { IsString, ValidateIf } from 'class-validator';


export class CreateFlow {
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
}