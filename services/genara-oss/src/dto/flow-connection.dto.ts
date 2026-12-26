import { IsString, ValidateIf } from 'class-validator';


export class FlowConnection {
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  connectionId?: string;
  @ValidateIf((_object, value) => value !== undefined)
  from?: unknown;
  @ValidateIf((_object, value) => value !== undefined)
  to?: unknown;
}