import { IsString, ValidateIf, IsArray, IsInt, IsObject, ValidateNested } from 'class-validator';
import { RunRecordStep } from './run-record-step.dto';
import { Type } from 'class-transformer';
import { RunLogLine } from './run-log-line.dto';


export class RunRecord {
  @IsString()
  id: string;
  @IsString()
  projectId: string;
  @IsString()
  status: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  phase?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  errorCode?: string;
  @IsString({ each: true })
  @IsArray()
  errors: string[];
  @IsString()
  startedAt: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  finishedAt?: string;
  @IsInt()
  @ValidateIf((_object, value) => value !== undefined)
  fileCount?: number;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  folder?: string;
  @Type(() => RunRecordStep)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  steps: RunRecordStep[];
  @Type(() => RunLogLine)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  log: RunLogLine[];
  logs: unknown;
  pluginVersions: unknown;
}