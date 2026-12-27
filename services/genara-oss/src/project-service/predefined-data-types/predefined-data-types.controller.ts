import { Controller, Get } from '@nestjs/common';

import { PredefinedDataType } from '../../dto/predefined-data-type.dto';
import { PredefinedDataTypesService } from './predefined-data-types.service';

@Controller('project-service')
export class PredefinedDataTypesController {
  constructor(private readonly predefinedDataTypes: PredefinedDataTypesService) {}

  @Get('/predefined-data-types')
  predefinedDataTypes2(): Promise<PredefinedDataType[]> {
    return this.predefinedDataTypes.predefinedDataTypes2();
  }
}
