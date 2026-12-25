import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module';
import { LocalServiceService } from './local-service.service';

describe('LocalServiceService', () => {
  it('is wired into the app', async () => {
    const app = await Test.createTestingModule({ imports: [AppModule] }).compile();
    expect(app.get(LocalServiceService)).toBeInstanceOf(LocalServiceService);
  });
});
