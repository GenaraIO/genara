import { IsInt, IsOptional } from 'class-validator';


export class FlowCanvas {
  nodes: unknown;
  edges: unknown;
  @IsInt()
  @IsOptional()
  version?: number;
}