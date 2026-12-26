import { Controller, Get } from '@nestjs/common';
import { PredefinedDataTypesService } from './predefined-data-types.service';

@Controller('project-service')
export class PredefinedDataTypesController {
  constructor(private readonly predefinedDataTypes: PredefinedDataTypesService) {}

  @Get('/predefined-data-types')
  predefinedDataTypes2(): Promise<unknown> {
    return this.predefinedDataTypes.predefinedDataTypes2();
  }
}
