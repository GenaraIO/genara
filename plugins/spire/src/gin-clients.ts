import type { PluginContext } from '@genara-io/plugin-sdk';
import { type App, editFile } from './edit.js';

/** `internal/services/tokens.go` of a service that makes calls for its users. */
const buildTokensGo = (modulePath: string): string => `package services

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"

	"golang.org/x/oauth2"
	"golang.org/x/oauth2/clientcredentials"

	"${modulePath}/internal/access"
)

// Tokens gets the tokens this service shows to other services beside its certificate, each good for one of them only.
type Tokens struct {
	id     string
	url    string
	client *http.Client
}

// NewTokens reads where the tokens come from; id is the name of this service there. It has no secret: the issuer knows
// it by its certificate (RFC 8705), which client shows.
func NewTokens(client *http.Client, id string) (*Tokens, error) {
	tokens := &Tokens{id: id, url: os.Getenv("AUTH_TOKEN_URL"), client: client}
	if tokens.url == "" {
		return nil, errors.New("AUTH_TOKEN_URL must be set: this service exchanges the tokens of its callers there")
	}
	return tokens, nil
}

// get returns, in a request of a user, a token that names the user and this service. Else it is empty: the certificate
// says who calls.
func (tokens *Tokens) get(ctx context.Context, audience string) (string, error) {
	caller := access.CurrentToken(ctx)
	if caller == nil {
		return "", nil
	}
	return caller.Exchange(audience, func(subject string) (string, error) {
		config := &clientcredentials.Config{
			ClientID:  tokens.id,
			TokenURL:  tokens.url,
			AuthStyle: oauth2.AuthStyleInParams,
			// RFC 8693, 2.1.
			EndpointParams: url.Values{
				"grant_type":         {"urn:ietf:params:oauth:grant-type:token-exchange"},
				"subject_token":      {subject},
				"subject_token_type": {"urn:ietf:params:oauth:token-type:access_token"},
				"audience":           {audience},
			},
		}
		return readToken(config.TokenSource(context.WithValue(ctx, oauth2.HTTPClient, tokens.client)))
	})
}

func readToken(source oauth2.TokenSource) (string, error) {
	token, err := source.Token()
	var refused *oauth2.RetrieveError
	if errors.As(err, &refused) && refused.ErrorCode == "" {
		// Without a code the error holds the whole answer, which no log should show.
		return "", fmt.Errorf("the token endpoint answered %s", refused.Response.Status)
	}
	if err != nil {
		return "", err
	}
	return token.AccessToken, nil
}
`;

/** The same file of a service that makes no call for a user. */
const CERTIFICATE_ONLY_TOKENS = `package services

import (
	"context"
	"net/http"
)

// Tokens is empty: this service makes no call for a user, and its certificate alone says who calls.
type Tokens struct{}

// NewTokens needs nothing of what it gets.
func NewTokens(*http.Client, string) (*Tokens, error) { return &Tokens{}, nil }

func (tokens *Tokens) get(context.Context, string) (string, error) { return "", nil }
`;

// The library of the token endpoint in go.mod and go.sum, a line each: `golang.org/x/oauth2 v0.38.0`.
const TOKEN_MODULE = /^\t?golang\.org\/x\/oauth2 .*\n/gm;

const at = (app: App, path: string): string => `${app.dir}/${path}`;

export const callsServices = (ctx: PluginContext, app: App): Promise<boolean> => ctx.workspace.exists(at(app, 'internal/services/call.go'));

/** Lets a call go out without a token, and gets one for a user without a secret; the certificate comes with the HTTP client of main.go. Says whether a call goes on for a user. */
export async function writeClients(ctx: PluginContext, app: App, modulePath: string): Promise<boolean> {
  const tokens = at(app, 'internal/services/tokens.go');
  const source = await ctx.workspace.read(tokens);
  if (source === null) return false;
  // Without a call for a user genara/gin writes no exchange, also in a service that checks its callers.
  const isUserNamed = source.includes('.Exchange(');
  await editFile(ctx, at(app, 'internal/services/call.go'), [
    ['\t\toutgoing.Header.Set("Authorization", "Bearer "+token)\n', '\t\tif token != "" {\n\t\t\toutgoing.Header.Set("Authorization", "Bearer "+token)\n\t\t}\n'],
  ]);
  await ctx.workspace.write(tokens, isUserNamed ? buildTokensGo(modulePath) : CERTIFICATE_ONLY_TOKENS);
  if (isUserNamed) {
    await editFile(ctx, at(app, 'internal/access/access.go'), [
      [
        '\tc.Request = c.Request.WithContext(keepToken(c.Request.Context(), raw))\n',
        '\tif caller.Service == "" || caller.Delegated {\n\t\t// Only the token of a user is traded on: a service alone is known by its certificate.\n\t\tc.Request = c.Request.WithContext(keepToken(c.Request.Context(), raw))\n\t}\n',
      ],
    ]);
    return true;
  }
  for (const file of ['go.mod', 'go.sum']) await ctx.workspace.write(at(app, file), (await ctx.workspace.read(at(app, file)))!.replace(TOKEN_MODULE, ''));
  return false;
}
