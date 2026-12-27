import { IsString, ValidateIf, IsBoolean } from 'class-validator';


export class ElementRefView {
  @IsString()
  type: string;
  @IsString()
  id: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  endpointKey?: string;
  @IsString()
  label: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  detail?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  serviceId?: string;
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  missing?: boolean;
}