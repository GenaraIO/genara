import { IsString, IsOptional, IsBoolean } from 'class-validator';


export class EnvironmentVariableRow {
  @IsString()
  id: string;
  @IsString()
  projectId: string;
  @IsString()
  key: string;
  @IsString()
  @IsOptional()
  value?: string;
  @IsString()
  kind: string;
  @IsBoolean()
  appliesToFutureServices: boolean;
  @IsString()
  createdAt: string;
  @IsString()
  updatedAt: string;
}