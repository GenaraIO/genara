import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module';
import { UiServiceService } from './ui-service.service';

describe('UiServiceService', () => {
  it('is wired into the app', async () => {
    const app = await Test.createTestingModule({ imports: [AppModule] }).compile();
    expect(app.get(UiServiceService)).toBeInstanceOf(UiServiceService);
  });
});
