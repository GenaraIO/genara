import { IsString, ValidateIf } from 'class-validator';


export class CreateConnection {
  from: unknown;
  to: unknown;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  access?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  flowId?: string;
}