import { inUnit, type PluginContext } from '@genara-io/plugin-sdk';
import { type App, DOCUMENT_PATH, type Edit, editFile, PAGE_PATH } from './edit.js';

export const isFastapiApp = (ctx: PluginContext, { unit }: App): Promise<boolean> => ctx.workspace.exists(inUnit(unit, 'app/main.py'));

const CLOSED = `# Without it there is no /openapi.json, /docs or /redoc: they show every route to whoever reaches the app.
OPENAPI_URL: str | None = None
`;

const OPEN = `# The API document; FastAPI serves its pages at ${PAGE_PATH} and /redoc.
OPENAPI_URL: str | None = "${DOCUMENT_PATH}"
`;

const REPLACED = `# app/document.py serves the document to callers with a token; the one of FastAPI goes to whoever reaches the app.
OPENAPI_URL: str | None = None
`;

/** FastAPI has no way to protect its own routes of the document, so the app serves it itself (fastapi.tiangolo.com/how-to/custom-docs-ui-assets). */
const DOCUMENT_PY = `"""The API document, for a caller with a valid token, and the page that shows it."""

from fastapi import APIRouter, Depends, Request
from fastapi.openapi.docs import get_swagger_ui_html
from fastapi.responses import HTMLResponse, JSONResponse

from app.access_control import read_caller

router = APIRouter(include_in_schema=False)


@router.get("${DOCUMENT_PATH}", dependencies=[Depends(read_caller)])
def read_document(request: Request) -> JSONResponse:
    return JSONResponse(request.app.openapi())


@router.get("${PAGE_PATH}")
def show_page(request: Request) -> HTMLResponse:
    """Open to anyone: the page names no route, it loads the document, which asks for the token."""
    return get_swagger_ui_html(openapi_url="${DOCUMENT_PATH.slice(1)}", title=request.app.title)
`;

const ROUTER_EDITS: Edit[] = [
  ['from app.routes import router\n', 'from app.document import router as document_router\nfrom app.routes import router\n'],
  ['app.include_router(router)\n', 'app.include_router(document_router)\napp.include_router(router)\n'],
];

export async function writeFastapi(ctx: PluginContext, { unit }: App): Promise<void> {
  const main = inUnit(unit, 'app/main.py');
  // genara/fastapi writes this file into an app that asks its callers for a token.
  if (!(await ctx.workspace.exists(inUnit(unit, 'app/access_control.py')))) return editFile(ctx, main, [[CLOSED, OPEN]]);
  await ctx.workspace.write(inUnit(unit, 'app/document.py'), DOCUMENT_PY);
  await editFile(ctx, main, [[CLOSED, REPLACED], ...ROUTER_EDITS]);
}
