import type { HttpMethod } from "@core/utils/constants";
import type { EndpointBodyRef, ResponseDataType } from "@core/schemas/endpoint";

export type {
  EndpointBodyRef,
  EndpointParameterDataTypeIds,
  ResponseDataType,
  CreateEndpointRequest,
  UpdateEndpointRequest,
} from "@core/schemas/endpoint";

// *DatatypeId spelled out, not intersected: responses send null, the request schema knows only undefined.
export type EndpointResponse = {
  id: string;
  serviceId: string;
  name: string;
  method: HttpMethod;
  path: string;
  description?: string | null;
  responseBody?: EndpointBodyRef;
  responseDataTypes?: ResponseDataType[];
  queryParamDatatypeId?: string | null;
  pathParamDatatypeId?: string | null;
  bodyDatatypeId?: string | null;
  headerDatatypeId?: string | null;
  formDatatypeId?: string | null;
  denyAll?: boolean;
  createdAt: string;
  updatedAt: string;
};
