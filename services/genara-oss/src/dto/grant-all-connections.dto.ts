import { IsString, ValidateIf } from 'class-validator';


export class GrantAllConnections {
  from: unknown;
  @IsString()
  serviceId: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  flowId?: string;
}