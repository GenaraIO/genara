import { IsArray, IsObject, ValidateNested, IsString, ValidateIf, IsDate } from 'class-validator';
import { ToolAccessView } from './tool-access-view.dto';
import { Type } from 'class-transformer';


export class ExternalToolView {
  @Type(() => ToolAccessView)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  access: ToolAccessView[];
  @IsString()
  id: string;
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  description: string | null;
  @Type(() => Date)
  @IsDate()
  createdAt: Date;
  @Type(() => Date)
  @IsDate()
  updatedAt: Date;
}