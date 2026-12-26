import { Controller, Get, Param } from '@nestjs/common';
import { ByAddressService } from './by-address.service';

@Controller('project-service')
export class ByAddressController {
  constructor(private readonly byAddress: ByAddressService) {}

  @Get('/by-address/:handle/:slug')
  resolveAddress(
    @Param('handle') handle: string,
    @Param('slug') slug: string,
  ): Promise<unknown> {
    return this.byAddress.resolveAddress(handle, slug);
  }
}
