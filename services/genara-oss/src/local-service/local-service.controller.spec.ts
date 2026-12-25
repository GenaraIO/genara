import { LocalServiceController } from './local-service.controller';

describe('LocalServiceController', () => {
  it('registerLocalPlugin hands the request to the service', async () => {
    const service = { registerLocalPlugin: jest.fn().mockResolvedValue(undefined) };
    const controller = new LocalServiceController(service as never);
    await controller.registerLocalPlugin();
    expect(service.registerLocalPlugin).toHaveBeenCalledTimes(1);
  });
});
