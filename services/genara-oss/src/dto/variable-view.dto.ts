import { IsArray, ValidateIf, IsString } from 'class-validator';


export class VariableView {
  masked: unknown;
  appliesToFutureServices: unknown;
  @IsArray()
  serviceIds: unknown[];
  overrides: unknown;
  createdAt: unknown;
  updatedAt: unknown;
  @ValidateIf((_object, value) => value !== undefined)
  fileName?: unknown;
  id: unknown;
  key: unknown;
  value: unknown;
  @IsString()
  kind: string;
}