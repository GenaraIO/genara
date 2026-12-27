import { IsString, ValidateIf, IsObject, ValidateNested } from 'class-validator';
import { ElementRef } from './element-ref.dto';
import { Type } from 'class-transformer';


export class FlowConnection {
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  connectionId?: string;
  @Type(() => ElementRef)
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  from?: ElementRef;
  @Type(() => ElementRef)
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  to?: ElementRef;
}