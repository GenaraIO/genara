import { IsString, ValidateIf, IsBoolean } from 'class-validator';


export class EnvironmentVariableRow {
  @IsString()
  id: string;
  @IsString()
  projectId: string;
  @IsString()
  key: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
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