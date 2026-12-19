import { UiServiceController } from './ui-service.controller';

describe('UiServiceController', () => {
  it('serveWebsite hands the request to the service', async () => {
    const service = { serveWebsite: jest.fn().mockResolvedValue(undefined) };
    const controller = new UiServiceController(service as never);
    await controller.serveWebsite();
    expect(service.serveWebsite).toHaveBeenCalledTimes(1);
  });
});
