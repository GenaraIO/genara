import { Controller, Get } from '@nestjs/common';
import { TrashService } from './trash.service';

@Controller('project-service')
export class TrashController {
  constructor(private readonly trash: TrashService) {}

  @Get('/trash')
  findTrash(): Promise<unknown> {
    return this.trash.findTrash();
  }
}
