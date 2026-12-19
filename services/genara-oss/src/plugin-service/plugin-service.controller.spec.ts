import { PluginServiceController } from './plugin-service.controller';

describe('PluginServiceController', () => {
  it('registerLocalPlugin hands the request to the service', async () => {
    const service = { registerLocalPlugin: jest.fn().mockResolvedValue(undefined) };
    const controller = new PluginServiceController(service as never);
    await controller.registerLocalPlugin();
    expect(service.registerLocalPlugin).toHaveBeenCalledTimes(1);
  });
});
