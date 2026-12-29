import type { PluginContext } from '@genara-io/plugin-sdk';
import { type App, editFile, writeSwitch } from './edit.js';
import { callsServices, writeClients } from './gin-clients.js';

/** `internal/spire/spire.go`. */
const SPIRE_GO = `// Package spire uses the certificate SPIRE gives the pod of this service: the service serves HTTPS with it, shows it to
// the services it calls and knows a calling service by its own.
package spire

import (
	"crypto/tls"
	"crypto/x509"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// The names the SPIFFE helper beside the service gives its files.
const (
	certificateFile = "fullchain.pem"
	keyFile         = "privkey.pem"
	bundleFile      = "bundle.pem"
)

// Identity is the certificate of this service, always the current one: SPIRE renews it every hour or sooner.
type Identity struct {
	off     bool
	folder  string
	mutex   sync.Mutex
	current *material
}

// Peer is the program at the other end of a connection. Name is set for one in the namespace of this service.
type Peer struct {
	ID   string
	Name string
}

type material struct {
	version     string
	namespace   string
	certificate tls.Certificate
	bundle      *x509.CertPool
	transport   *http.Transport
}

// Load reads the certificate from SPIFFE_CERT_DIR. SPIFFE_MTLS=off is for a machine without SPIRE only: the service
// then serves plain HTTP and has no name to show to other services.
func Load() (*Identity, error) {
	if os.Getenv("SPIFFE_MTLS") == "off" {
		slog.Warn("SPIFFE_MTLS=off: plain HTTP, and no service can tell who calls it")
		return &Identity{off: true}, nil
	}
	folder := os.Getenv("SPIFFE_CERT_DIR")
	if folder == "" {
		folder = "/certs/spiffe"
	}
	identity := &Identity{folder: folder}
	if _, err := identity.read(); err != nil {
		return nil, fmt.Errorf("no certificate of SPIRE in %s; on a machine without SPIRE set SPIFFE_MTLS=off: %w", folder, err)
	}
	return identity, nil
}

// Off tells whether this service runs without SPIRE.
func (identity *Identity) Off() bool { return identity.off }

// Serve serves HTTPS with the certificate until the server is shut down. A caller without a certificate gets in, for the
// public routes: who may call a route is decided there.
func (identity *Identity) Serve(server *http.Server) error {
	if identity.off {
		return server.ListenAndServe()
	}
	server.TLSConfig = &tls.Config{
		MinVersion: tls.VersionTLS12,
		GetConfigForClient: func(*tls.ClientHelloInfo) (*tls.Config, error) {
			current, err := identity.read()
			if err != nil {
				return nil, err
			}
			return &tls.Config{
				MinVersion:   tls.VersionTLS12,
				NextProtos:   []string{"h2", "http/1.1"},
				Certificates: []tls.Certificate{current.certificate},
				ClientAuth:   tls.VerifyClientCertIfGiven,
				ClientCAs:    current.bundle,
			}, nil
		},
	}
	return server.ListenAndServeTLS("", "")
}

// Client calls other services and the issuer of the tokens: it shows the certificate and trusts SPIRE and the public
// authorities.
func (identity *Identity) Client() *http.Client {
	if identity.off {
		return &http.Client{Timeout: 10 * time.Second}
	}
	return &http.Client{Timeout: 10 * time.Second, Transport: transport{identity}}
}

// ReadPeer is who opened the connection of a request, by a certificate SPIRE signed; empty without one.
func (identity *Identity) ReadPeer(request *http.Request) Peer {
	if identity.off || request.TLS == nil || len(request.TLS.VerifiedChains) == 0 {
		return Peer{}
	}
	id, ok := findID(request.TLS.VerifiedChains[0][0])
	current, err := identity.read()
	if !ok || err != nil {
		return Peer{}
	}
	name, isNear := strings.CutPrefix(id, current.namespace)
	if !isNear || strings.Contains(name, "/") {
		return Peer{ID: id}
	}
	return Peer{ID: id, Name: name}
}

// transport uses the connections of the current certificate.
type transport struct{ identity *Identity }

func (transport transport) RoundTrip(request *http.Request) (*http.Response, error) {
	current, err := transport.identity.read()
	if err != nil {
		return nil, err
	}
	return current.transport.RoundTrip(request)
}

// read is the current certificate. The files are written one after the other: until they fit together the former one stays.
func (identity *Identity) read() (*material, error) {
	identity.mutex.Lock()
	defer identity.mutex.Unlock()
	version, err := readVersion(identity.folder)
	if err == nil && (identity.current == nil || identity.current.version != version) {
		var renewed *material
		if renewed, err = loadMaterial(identity.folder, version); err == nil {
			if identity.current != nil {
				identity.current.transport.CloseIdleConnections()
				slog.Info("SPIRE: certificate renewed")
			}
			identity.current = renewed
		}
	}
	if identity.current != nil {
		return identity.current, nil
	}
	return nil, err
}

func readVersion(folder string) (string, error) {
	var version strings.Builder
	for _, file := range []string{certificateFile, keyFile, bundleFile} {
		info, err := os.Stat(filepath.Join(folder, file))
		if err != nil {
			return "", err
		}
		fmt.Fprintf(&version, "%d ", info.ModTime().UnixNano())
	}
	return version.String(), nil
}

func loadMaterial(folder, version string) (*material, error) {
	certificate, err := tls.LoadX509KeyPair(filepath.Join(folder, certificateFile), filepath.Join(folder, keyFile))
	if err != nil {
		return nil, err
	}
	id, ok := findID(certificate.Leaf)
	if !ok {
		return nil, errors.New("the certificate of this service has no SPIFFE ID")
	}
	authorities, err := fs.ReadFile(os.DirFS(folder), bundleFile)
	if err != nil {
		return nil, err
	}
	bundle := x509.NewCertPool()
	if !bundle.AppendCertsFromPEM(authorities) {
		return nil, errors.New(bundleFile + " holds no certificate")
	}
	trusted, err := x509.SystemCertPool()
	if err != nil {
		trusted = x509.NewCertPool()
	}
	trusted.AppendCertsFromPEM(authorities)
	return &material{
		version:     version,
		namespace:   id[:strings.LastIndex(id, "/")+1],
		certificate: certificate,
		bundle:      bundle,
		transport: &http.Transport{
			TLSClientConfig: &tls.Config{
				MinVersion:   tls.VersionTLS12,
				Certificates: []tls.Certificate{certificate},
				RootCAs:      trusted,
			},
			IdleConnTimeout:     90 * time.Second,
			TLSHandshakeTimeout: 10 * time.Second,
		},
	}, nil
}

// findID is the SPIFFE ID of a certificate; one with several URIs is not valid (X509-SVID, 5.2).
func findID(certificate *x509.Certificate) (string, bool) {
	if len(certificate.URIs) != 1 || certificate.URIs[0].Scheme != "spiffe" {
		return "", false
	}
	return certificate.URIs[0].String(), true
}
`;

const buildBinding = (frontDoor: string | undefined): string => `// bind lets a token that names a calling service count only on a connection with the certificate of that service.
func (control *Control) bind(caller Caller, peer spire.Peer) (Caller, error) {
	if caller.Service == "" || control.identity.Off() {
		return caller, nil
	}
	if peer.ID == "" || (caller.Service != peer.ID && caller.Service != peer.Name) {
		return Caller{}, errors.New("the token names another service than the certificate")
	}
	caller.Service = peer.Name
${
  frontDoor === undefined
    ? ''
    : `	if peer.Name == frontDoor {
		caller.Service = ""
		caller.Delegated = false
	}
`
}	return caller, nil
}

`;

const buildAccessEdits = (modulePath: string, frontDoor: string | undefined): [string, string][] => [
  ['\t"golang.org/x/time/rate"\n)\n', `\t"golang.org/x/time/rate"\n\n\t"${modulePath}/internal/spire"\n)\n`],
  [
    'const callerKey = "access.caller"\n',
    `const callerKey = "access.caller"\n${frontDoor === undefined ? '' : `\n// frontDoor passes the calls of users on, so its name in a token says that nobody else calls for the user.\nconst frontDoor = "${frontDoor}"\n`}`,
  ],
  ['\tkeys   keyfunc.Keyfunc\n\tparser *jwt.Parser\n', '\tkeys     keyfunc.Keyfunc\n\tparser   *jwt.Parser\n\tidentity *spire.Identity\n'],
  ['func NewControl(ctx context.Context, issuer, jwksURL string) (*Control, error) {', 'func NewControl(ctx context.Context, issuer, jwksURL string, identity *spire.Identity) (*Control, error) {'],
  ['\t\tHTTPTimeout: 10 * time.Second,\n', '\t\tClient:      identity.Client(),\n\t\tHTTPTimeout: 10 * time.Second,\n'],
  ['return &Control{keys: keys, parser: jwt.NewParser(', 'return &Control{keys: keys, identity: identity, parser: jwt.NewParser('],
  [
    '\traw, err := request.BearerExtractor{}.ExtractToken(c.Request)\n\tif err != nil {\n',
    `\tpeer := control.identity.ReadPeer(c.Request)\n\traw, err := request.BearerExtractor{}.ExtractToken(c.Request)\n\tif err != nil && peer.Name != ""${frontDoor === undefined ? '' : ' && peer.Name != frontDoor'} {\n\t\t// A service needs no token: its certificate names it.\n\t\tcaller := Caller{ID: peer.Name, Service: peer.Name, Claims: jwt.MapClaims{"sub": peer.ID}}\n\t\tc.Set(callerKey, caller)\n\t\treturn caller, true\n\t}\n\tif err != nil {\n`,
  ],
  ['\tcaller, err := buildCaller(claims)\n\tif err != nil {\n', '\tcaller, err := buildCaller(claims)\n\tif err == nil {\n\t\tcaller, err = control.bind(caller, peer)\n\t}\n\tif err != nil {\n'],
  ['func (control *Control) hasKeys(', `${buildBinding(frontDoor)}func (control *Control) hasKeys(`],
];

const at = (app: App, path: string): string => `${app.dir}/${path}`;

export const isGinApp = (ctx: PluginContext, app: App): Promise<boolean> => ctx.workspace.exists(at(app, 'cmd/server/main.go'));

export async function writeGin(ctx: PluginContext, app: App): Promise<void> {
  // The first line of go.mod: `module` and the path of the module.
  const modulePath = /^module (\S+)$/m.exec((await ctx.workspace.read(at(app, 'go.mod'))) ?? '')?.[1];
  if (modulePath === undefined) throw new Error(`${at(app, 'go.mod')} names no module`);
  const access = at(app, 'internal/access/access.go');
  const isChecked = await ctx.workspace.exists(access);
  const isCalling = await callsServices(ctx, app);
  await ctx.workspace.write(at(app, 'internal/spire/spire.go'), SPIRE_GO);
  await editFile(ctx, at(app, 'cmd/server/main.go'), [
    // The last import: its path comes behind those of the other packages of the service.
    [')\n\nconst maxBodyBytes = ', `\t"${modulePath}/internal/spire"\n)\n\nconst maxBodyBytes = `],
    ['\tdefer stop()\n', '\tdefer stop()\n\tidentity, err := spire.Load()\n\tif err != nil {\n\t\treturn err\n\t}\n'],
    ['server.ListenAndServe()', 'identity.Serve(server)'],
    ...(isChecked ? ([['os.Getenv("AUTH_JWKS_URL"))', 'os.Getenv("AUTH_JWKS_URL"), identity)']] as [string, string][]) : []),
    ...(isCalling ? ([['&http.Client{Timeout: 10 * time.Second}', 'identity.Client()']] as [string, string][]) : []),
  ]);
  if (isChecked) await editFile(ctx, access, buildAccessEdits(modulePath, app.frontDoor));
  const isUserNamed = isCalling && (await writeClients(ctx, app, modulePath));
  await writeSwitch(ctx, app, isUserNamed ? ['AUTH_CLIENT_SECRET'] : ['AUTH_CLIENT_SECRET', 'AUTH_TOKEN_URL']);
}
