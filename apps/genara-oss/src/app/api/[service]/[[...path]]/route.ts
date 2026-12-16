import { NextResponse, type NextRequest } from "next/server";
import { getService } from "../../../../server/app";
import { handleApiRequest } from "../../../../server/api/router";
import type { UiServiceService } from "../../../../ui-service/ui-service.service";

type Context = { params: Promise<{ service: string; path?: string[] }> };

async function readUploadedFile(request: NextRequest) {
  try {
    const form = await request.formData();
    const entry = form.get("file");
    if (!(entry instanceof File)) return undefined;
    return { bytes: new Uint8Array(await entry.arrayBuffer()), type: entry.type };
  } catch {
    return undefined;
  }
}

async function respond(request: NextRequest, { params }: Context) {
  const { service, path } = await params;
  const isMultipart = request.headers.get("content-type")?.startsWith("multipart/form-data");
  const file = isMultipart ? await readUploadedFile(request) : undefined;
  const body = isMultipart ? {} : await request.json().catch(() => ({}));

  // Touch the Nest app first so the data folder and the migrations are ready.
  await getService<UiServiceService>("UiServiceService");
  const result = await handleApiRequest({
    method: request.method,
    segments: [service, ...(path ?? [])],
    query: request.nextUrl.searchParams,
    body: body as Record<string, unknown>,
    file,
  });

  if (result.bytes) {
    return new NextResponse(Buffer.from(result.bytes), {
      status: result.status,
      headers: {
        "Content-Type": result.contentType ?? "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  if (result.redirect) return NextResponse.redirect(new URL(result.redirect, request.url));

  return result.body === undefined
    ? new NextResponse(null, { status: result.status })
    : NextResponse.json(result.body, { status: result.status });
}

export const GET = respond;
export const POST = respond;
export const PUT = respond;
export const PATCH = respond;
export const DELETE = respond;
