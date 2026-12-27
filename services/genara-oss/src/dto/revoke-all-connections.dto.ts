import { IsString, IsObject, ValidateNested } from 'class-validator';
import { ElementRef } from './element-ref.dto';
import { Type } from 'class-transformer';


export class RevokeAllConnections {
  @IsString()
  serviceId: string;
  @Type(() => ElementRef)
  @IsObject()
  @ValidateNested()
  from: ElementRef;
}