import { IsInt, ValidateIf, IsObject, ValidateNested } from 'class-validator';
import { FlowConnectionsViewFlow } from './flow-connections-view-flow.dto';
import { Type } from 'class-transformer';


export class FlowConnectionsView {
  @IsInt()
  added: number;
  @Type(() => FlowConnectionsViewFlow)
  @ValidateIf((_object, value) => value !== null)
  @IsObject()
  @ValidateNested()
  flow: FlowConnectionsViewFlow | null;
}