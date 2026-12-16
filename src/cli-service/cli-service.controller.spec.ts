import { CliServiceController } from './cli-service.controller';

describe('CliServiceController', () => {
  it('genaraInit hands the request to the service', async () => {
    const service = { genaraInit: jest.fn().mockResolvedValue(undefined) };
    const controller = new CliServiceController(service as never);
    await controller.genaraInit({} as never);
    expect(service.genaraInit).toHaveBeenCalledTimes(1);
  });

  it('genaraLink hands the request to the service', async () => {
    const service = { genaraLink: jest.fn().mockResolvedValue(undefined) };
    const controller = new CliServiceController(service as never);
    await controller.genaraLink({} as never);
    expect(service.genaraLink).toHaveBeenCalledTimes(1);
  });

  it('genaraLogin hands the request to the service', async () => {
    const service = { genaraLogin: jest.fn().mockResolvedValue(undefined) };
    const controller = new CliServiceController(service as never);
    await controller.genaraLogin({} as never);
    expect(service.genaraLogin).toHaveBeenCalledTimes(1);
  });

  it('genaraPluginDev hands the request to the service', async () => {
    const service = { genaraPluginDev: jest.fn().mockResolvedValue(undefined) };
    const controller = new CliServiceController(service as never);
    await controller.genaraPluginDev({} as never);
    expect(service.genaraPluginDev).toHaveBeenCalledTimes(1);
  });

  it('genaraPluginPack hands the request to the service', async () => {
    const service = { genaraPluginPack: jest.fn().mockResolvedValue(undefined) };
    const controller = new CliServiceController(service as never);
    await controller.genaraPluginPack({} as never);
    expect(service.genaraPluginPack).toHaveBeenCalledTimes(1);
  });

  it('genaraPluginTrust hands the request to the service', async () => {
    const service = { genaraPluginTrust: jest.fn().mockResolvedValue(undefined) };
    const controller = new CliServiceController(service as never);
    await controller.genaraPluginTrust({} as never);
    expect(service.genaraPluginTrust).toHaveBeenCalledTimes(1);
  });

  it('genaraPublish hands the request to the service', async () => {
    const service = { genaraPublish: jest.fn().mockResolvedValue(undefined) };
    const controller = new CliServiceController(service as never);
    await controller.genaraPublish({} as never);
    expect(service.genaraPublish).toHaveBeenCalledTimes(1);
  });

  it('genaraRender hands the request to the service', async () => {
    const service = { genaraRender: jest.fn().mockResolvedValue(undefined) };
    const controller = new CliServiceController(service as never);
    await controller.genaraRender({} as never);
    expect(service.genaraRender).toHaveBeenCalledTimes(1);
  });

  it('genaraRun hands the request to the service', async () => {
    const service = { genaraRun: jest.fn().mockResolvedValue(undefined) };
    const controller = new CliServiceController(service as never);
    await controller.genaraRun();
    expect(service.genaraRun).toHaveBeenCalledTimes(1);
  });

  it('genaraServe hands the request to the service', async () => {
    const service = { genaraServe: jest.fn().mockResolvedValue(undefined) };
    const controller = new CliServiceController(service as never);
    await controller.genaraServe({} as never);
    expect(service.genaraServe).toHaveBeenCalledTimes(1);
  });

  it('genaraWatch hands the request to the service', async () => {
    const service = { genaraWatch: jest.fn().mockResolvedValue(undefined) };
    const controller = new CliServiceController(service as never);
    await controller.genaraWatch();
    expect(service.genaraWatch).toHaveBeenCalledTimes(1);
  });
});
