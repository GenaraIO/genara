import { PluginServiceController } from './plugin-service.controller';

describe('PluginServiceController', () => {
  it('artifact hands the request to the service', async () => {
    const service = { artifact: jest.fn().mockResolvedValue(undefined) };
    const controller = new PluginServiceController(service as never);
    await controller.artifact({} as never);
    expect(service.artifact).toHaveBeenCalledTimes(1);
  });

  it('catalog hands the request to the service', async () => {
    const service = { catalog: jest.fn().mockResolvedValue(undefined) };
    const controller = new PluginServiceController(service as never);
    await controller.catalog();
    expect(service.catalog).toHaveBeenCalledTimes(1);
  });

  it('contributions hands the request to the service', async () => {
    const service = { contributions: jest.fn().mockResolvedValue(undefined) };
    const controller = new PluginServiceController(service as never);
    await controller.contributions({} as never);
    expect(service.contributions).toHaveBeenCalledTimes(1);
  });

  it('publish hands the request to the service', async () => {
    const service = { publish: jest.fn().mockResolvedValue(undefined) };
    const controller = new PluginServiceController(service as never);
    await controller.publish({} as never);
    expect(service.publish).toHaveBeenCalledTimes(1);
  });

  it('registerLocalPlugin hands the request to the service', async () => {
    const service = { registerLocalPlugin: jest.fn().mockResolvedValue(undefined) };
    const controller = new PluginServiceController(service as never);
    await controller.registerLocalPlugin();
    expect(service.registerLocalPlugin).toHaveBeenCalledTimes(1);
  });
});
