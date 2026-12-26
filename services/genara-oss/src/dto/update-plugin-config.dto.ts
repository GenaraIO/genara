import { ValidateIf } from 'class-validator';


export class UpdatePluginConfig {
  @ValidateIf((_object, value) => value !== undefined)
  options?: unknown;
  @ValidateIf((_object, value) => value !== undefined)
  rules?: unknown;
}