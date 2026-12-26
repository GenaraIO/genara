import { IsArray, IsObject, ValidateNested } from 'class-validator';
import { FlowPaletteViewEndpoint } from './flow-palette-view-endpoint.dto';
import { Type } from 'class-transformer';
import { FlowPaletteViewFunction } from './flow-palette-view-function.dto';
import { FlowPaletteViewEvent } from './flow-palette-view-event.dto';
import { FlowPaletteViewCronJob } from './flow-palette-view-cron-job.dto';
import { FlowPaletteViewDatabase } from './flow-palette-view-database.dto';
import { FlowPaletteViewTool } from './flow-palette-view-tool.dto';
import { FlowPaletteViewActor } from './flow-palette-view-actor.dto';
import { FlowPaletteViewService } from './flow-palette-view-service.dto';


export class FlowPaletteView {
  @Type(() => FlowPaletteViewEndpoint)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  endpoints: FlowPaletteViewEndpoint[];
  @Type(() => FlowPaletteViewFunction)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  functions: FlowPaletteViewFunction[];
  @Type(() => FlowPaletteViewEvent)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  events: FlowPaletteViewEvent[];
  @Type(() => FlowPaletteViewCronJob)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  cronJobs: FlowPaletteViewCronJob[];
  @Type(() => FlowPaletteViewDatabase)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  databases: FlowPaletteViewDatabase[];
  @Type(() => FlowPaletteViewTool)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  tools: FlowPaletteViewTool[];
  @Type(() => FlowPaletteViewActor)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  actors: FlowPaletteViewActor[];
  @Type(() => FlowPaletteViewService)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  services: FlowPaletteViewService[];
}