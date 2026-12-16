import { IsOptional } from 'class-validator';


export class UpdatePluginConfig {
  @IsOptional()
  options?: unknown;
  @IsOptional()
  rules?: unknown;
}