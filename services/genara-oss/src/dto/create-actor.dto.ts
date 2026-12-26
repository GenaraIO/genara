import { IsString, ValidateIf } from 'class-validator';


export class CreateActor {
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  role?: string;
}