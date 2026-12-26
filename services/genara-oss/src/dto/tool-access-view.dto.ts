import { IsString, ValidateIf, IsArray, IsObject, ValidateNested } from 'class-validator';
import { ToolAccessViewFlow } from './tool-access-view-flow.dto';
import { Type } from 'class-transformer';


export class ToolAccessView {
  @IsString()
  actorType: string;
  @IsString()
  actorRef: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  actorId?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  endpointKey: string | null;
  @Type(() => ToolAccessViewFlow)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  flows: ToolAccessViewFlow[];
}