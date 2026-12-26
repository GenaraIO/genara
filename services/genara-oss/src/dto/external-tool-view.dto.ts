import { IsArray, IsObject, ValidateNested } from 'class-validator';
import { ToolAccessView } from './tool-access-view.dto';
import { Type } from 'class-transformer';


export class ExternalToolView {
  @Type(() => ToolAccessView)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  access: ToolAccessView[];
  id: unknown;
  name: unknown;
  description: unknown;
  createdAt: unknown;
  updatedAt: unknown;
}