import { IsString, IsBoolean, IsOptional } from 'class-validator';


export class PluginInstallationsQuery {
  @IsString()
  projectId: string;
  @IsBoolean()
  @IsOptional()
  excludeDescription?: boolean;
}