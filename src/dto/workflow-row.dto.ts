import { IsString } from 'class-validator';


export class WorkflowRow {
  @IsString()
  id: string;
  @IsString()
  projectId: string;
  @IsString()
  name: string;
  @IsString()
  description: string;
  elements: unknown;
  connectors: unknown;
  @IsString()
  createdAt: string;
  @IsString()
  updatedAt: string;
}