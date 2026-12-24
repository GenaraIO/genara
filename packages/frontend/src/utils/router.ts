"use client";

import { useRouter } from "next/navigation";
import { ROUTES, type ProjectRef } from "./routes";

export function useAppRouter() {
  const router = useRouter();

  return {
    toProjects: () => router.push(ROUTES.projects),
    toProject: (ref: ProjectRef) => router.push(ROUTES.project(ref)),

    toProjectOverview: (ref: ProjectRef) => router.push(ROUTES.projectOverview(ref)),
    toProjectServices: (ref: ProjectRef) => router.push(ROUTES.projectServices(ref)),
    toProjectService: (ref: ProjectRef, serviceId: string) =>
      router.push(ROUTES.projectService(ref, serviceId)),
    toProjectDataTypes: (ref: ProjectRef) => router.push(ROUTES.projectDataTypes(ref)),
    toProjectDataTypeDetail: (ref: ProjectRef, dataTypeId: string) =>
      router.push(ROUTES.projectDataTypeDetail(ref, dataTypeId)),
    toProjectEndpoints: (ref: ProjectRef) => router.push(ROUTES.projectEndpoints(ref)),
    toProjectFlows: (ref: ProjectRef) => router.push(ROUTES.projectFlows(ref)),
    toProjectFlow: (ref: ProjectRef, flowId: string) => router.push(ROUTES.projectFlow(ref, flowId)),
    toProjectEnvironmentVariables: (ref: ProjectRef) =>
      router.push(ROUTES.projectEnvironmentVariables(ref)),
    toProjectEnvironmentVariablesImport: (ref: ProjectRef) =>
      router.push(ROUTES.projectEnvironmentVariablesImport(ref)),
    toProjectSettings: (ref: ProjectRef) => router.push(ROUTES.projectSettings(ref)),
    toProjectHistory: (ref: ProjectRef) => router.push(ROUTES.projectHistory(ref)),

    back: () => router.back(),

    push: (url: string) => router.push(url),
  };
}
