import { IsObject, ValidateNested, IsString, ValidateIf } from 'class-validator';
import { ElementRef } from './element-ref.dto';
import { Type } from 'class-transformer';


export class CreateConnection {
  @Type(() => ElementRef)
  @IsObject()
  @ValidateNested()
  from: ElementRef;
  @Type(() => ElementRef)
  @IsObject()
  @ValidateNested()
  to: ElementRef;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  access?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  flowId?: string;
}