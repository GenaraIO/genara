import { IsInt, IsOptional } from 'class-validator';


export class WorkflowCanvas {
  elements: unknown;
  connectors: unknown;
  @IsInt()
  @IsOptional()
  version?: number;
}