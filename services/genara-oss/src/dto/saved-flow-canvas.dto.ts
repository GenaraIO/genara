import { IsBoolean, IsInt, ValidateIf } from 'class-validator';


export class SavedFlowCanvas {
  @IsBoolean()
  success: boolean;
  @IsInt()
  @ValidateIf((_object, value) => value !== undefined)
  version?: number;
  @IsInt()
  createdConnections: number;
}