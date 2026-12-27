import { IsString, IsObject, ValidateNested, ValidateIf } from 'class-validator';
import { ElementRef } from './element-ref.dto';
import { Type } from 'class-transformer';


export class GrantAllConnections {
  @IsString()
  serviceId: string;
  @Type(() => ElementRef)
  @IsObject()
  @ValidateNested()
  from: ElementRef;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  flowId?: string;
}