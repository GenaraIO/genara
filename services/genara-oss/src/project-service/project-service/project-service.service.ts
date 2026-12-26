import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { CreateProjectRequest } from '../../dto/create-project-request.dto';
import type { CreateProjectResponse } from '../../dto/create-project-response.dto';
import type { DeleteProjectResponse } from '../../dto/delete-project-response.dto';
import type { FindProjectResponse } from '../../dto/find-project-response.dto';
import type { FindProject } from '../../dto/find-project.dto';
import type { GetProjectResponse } from '../../dto/get-project-response.dto';
import type { UpdateProjectRequest } from '../../dto/update-project-request.dto';
import type { UpdateProjectResponse } from '../../dto/update-project-response.dto';
import { RecordService } from '../../history-service/record/record.service';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class ProjectServiceService {
  constructor(
    private readonly record: RecordService,
    private readonly localDbPrisma: LocalDbPrismaService,
    private readonly projectDbPrisma: ProjectDbPrismaService,
  ) {}

  async createProject(
    body: CreateProjectRequest,
  ): Promise<CreateProjectResponse> {
    return callCore('POST', ['project-service'], { body });
  }

  async findProjects(query: FindProject): Promise<FindProjectResponse> {
    return callCore('GET', ['project-service'], { query });
  }

  async deleteProject(projectId: string): Promise<DeleteProjectResponse> {
    return callCore('DELETE', ['project-service', projectId]);
  }

  async updateProject(
    projectId: string,
    body: UpdateProjectRequest,
  ): Promise<UpdateProjectResponse> {
    return callCore('PATCH', ['project-service', projectId], { body });
  }

  async getProject(projectId: string): Promise<GetProjectResponse> {
    return callCore('GET', ['project-service', projectId]);
  }
}
