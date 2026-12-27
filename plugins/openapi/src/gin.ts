import { inUnit, type PluginContext } from '@genara-io/plugin-sdk';
import { buildDocument } from './document.js';
import { type App, DOCUMENT_PATH, editFile, PAGE_PATH } from './edit.js';

export const isGinApp = (ctx: PluginContext, { unit }: App): Promise<boolean> => ctx.workspace.exists(inUnit(unit, 'internal/api/routes.go'));

const UI = 'https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.36.0';

// The hashes are those of the two files in swagger-ui-dist 5.36.0 on npm: a new version needs new ones, or the browser refuses it.
const PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>API</title>
    <link rel="stylesheet" href="${UI}/swagger-ui.css" integrity="sha384-z/AtSaOHGn5MJ5auAHXUypohywlIWLBZo1jeGmhdpVIbCnFhxAH92cwdV41oyINc" crossorigin="anonymous">
  </head>
  <body>
    <div id="swagger-ui"></div>
    <script src="${UI}/swagger-ui-bundle.js" integrity="sha384-fUpRgC19yPykTqzdrUbdAg8NTiu16NEKf9U12J+IJWCg8/1mEI8f2+PEIz60Wyd+" crossorigin="anonymous"></script>
    <script>SwaggerUIBundle({ url: '${DOCUMENT_PATH.slice(1)}', dom_id: '#swagger-ui' })</script>
  </body>
</html>
`;

function renderDocumentGo(modulePath: string, isChecked: boolean): string {
  return `package api

import (
	_ "embed"
	"net/http"

	"github.com/gin-gonic/gin"
${isChecked ? `\n\t"${modulePath}/internal/access"\n` : ''})

// apiDocument is the OpenAPI document, written from the model of the project. Nothing reads it off the handlers: a
// route added by hand needs an entry in document.json as well.
//
//go:embed document.json
var apiDocument []byte

// apiDocumentPage shows the document with Swagger UI; the hashes let the browser take exactly these files.
const apiDocumentPage = \`${PAGE}\`

${
  isChecked
    ? '// registerDocument adds the document, for a caller with a valid token, and its page, which names no route.\nfunc registerDocument(r gin.IRouter, control *access.Control) {'
    : '// registerDocument adds the document and its page.\nfunc registerDocument(r gin.IRouter) {'
}
	r.GET("${DOCUMENT_PATH}", ${isChecked ? 'control.SignedIn(), ' : ''}func(c *gin.Context) {
		c.Data(http.StatusOK, "application/json; charset=utf-8", apiDocument)
	})
	r.GET("${PAGE_PATH}", func(c *gin.Context) {
		c.Data(http.StatusOK, "text/html; charset=utf-8", []byte(apiDocumentPage))
	})
}
`;
}

// The first line of go.mod: captures the module path.
const MODULE = /^module (\S+)$/m;

export async function writeGin(ctx: PluginContext, { unit, title, description }: App): Promise<void> {
  // genara/gin writes this file into an app that asks its callers for a token.
  const isChecked = await ctx.workspace.exists(inUnit(unit, 'internal/access/access.go'));
  const modulePath = MODULE.exec((await ctx.workspace.read(inUnit(unit, 'go.mod'))) ?? '')?.[1];
  if (modulePath === undefined) throw new Error(`${unit.dir}/go.mod names no module`);
  const document = buildDocument(ctx, unit.serviceIds[0]!, { title, description }, isChecked);
  await ctx.workspace.write(inUnit(unit, 'internal/api/document.json'), `${JSON.stringify(document, null, 2)}\n`);
  await ctx.workspace.write(inUnit(unit, 'internal/api/document.go'), renderDocumentGo(modulePath, isChecked));
  const signature = `func Register(r gin.IRouter, h *Handler${isChecked ? ', control *access.Control' : ''}) {\n`;
  await editFile(ctx, inUnit(unit, 'internal/api/routes.go'), [[signature, `${signature}\tregisterDocument(r${isChecked ? ', control' : ''})\n`]]);
}
