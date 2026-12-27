import { IsString, ValidateIf } from 'class-validator';


export class ElementRef {
  @IsString()
  type: string;
  @IsString()
  id: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  endpointKey?: string;
}