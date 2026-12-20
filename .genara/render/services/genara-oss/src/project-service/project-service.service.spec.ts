import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module';
import { ProjectServiceService } from './project-service.service';

describe('ProjectServiceService', () => {
  it('is wired into the app', async () => {
    const app = await Test.createTestingModule({ imports: [AppModule] }).compile();
    expect(app.get(ProjectServiceService)).toBeInstanceOf(ProjectServiceService);
  });
});
