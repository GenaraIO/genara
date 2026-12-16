import { Injectable, Inject, forwardRef, NotImplementedException } from '@nestjs/common';
import { ProjectServiceService } from '../project-service/project-service.service';

type Relation<T> = T;

@Injectable()
export class McpServiceService {
  constructor(
    @Inject(forwardRef(() => ProjectServiceService)) private readonly projectService: Relation<ProjectServiceService>,
  ) {}

  async mcp(): Promise<void> {
    throw new NotImplementedException('POST /mcp');
  }
}
