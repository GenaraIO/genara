import { IsString, ValidateIf } from 'class-validator';


export class FlowPaletteViewDatabase {
  @IsString()
  label: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  detail?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  serviceId?: string;
  @IsString()
  id: string;
}