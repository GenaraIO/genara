import { IsInt, ValidateIf, Min, Max } from 'class-validator';


export class FlowCanvas {
  nodes: unknown;
  edges: unknown;
  @IsInt()
  @ValidateIf((_object, value) => value !== undefined)
  @Min(-9007199254740991)
  @Max(9007199254740991)
  version?: number;
}