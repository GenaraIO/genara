import type { PluginContext } from '@genara-io/plugin-sdk';
import { type App, editFile, writeSwitch } from './edit.js';
import { buildClientContextJava, writeClients } from './spring-boot-clients.js';

const buildIdentityJava = (packageName: string, frontDoor: string | undefined): string => `package ${packageName}.spire;

import jakarta.servlet.http.HttpServletRequest;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.security.cert.CertificateParsingException;
import java.security.cert.X509Certificate;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ssl.SslBundles;
import org.springframework.stereotype.Component;

/** The names in the certificates SPIRE signs: that of this service and those of its callers. */
@Component
public class SpireIdentity {

  /** The program at the other end of a connection; the name is there for one in the namespace of this service. */
  public record Peer(String id, String name) {}

  // The part of the ID all services of this namespace share: spiffe://<trust domain>/ns/<namespace>/sa/
  private final String namespace;

  SpireIdentity(SslBundles bundles, @Value("\${server.ssl.enabled}") boolean isEnabled) throws GeneralSecurityException {
    if (!isEnabled) {
      namespace = null;
      return;
    }
    KeyStore keys = bundles.getBundle("spire").getStores().getKeyStore();
    String id = findId((X509Certificate) keys.getCertificate(keys.aliases().nextElement()));
    if (id == null) throw new IllegalStateException("The certificate of this service has no SPIFFE ID");
    namespace = id.substring(0, id.lastIndexOf('/') + 1);
  }

  /** False on a machine without SPIRE only, with SPIFFE_MTLS=off. */
  public boolean isEnabled() {
    return namespace != null;
  }

  /** Who opened the connection of a request; null without a certificate. The server refuses one SPIRE did not sign. */
  public Peer readPeer(HttpServletRequest request) {
    X509Certificate[] chain = (X509Certificate[]) request.getAttribute("jakarta.servlet.request.X509Certificate");
    return isEnabled() && chain != null && chain.length > 0 ? readPeer(chain[0]) : null;
  }
${
  frontDoor === undefined
    ? ''
    : `
  /** The front door passes the calls of users on: its name in a token says that nobody else calls for the user. */
  public boolean isFrontDoor(Peer peer) {
    return "${frontDoor}".equals(peer.name());
  }
`
}
  private Peer readPeer(X509Certificate certificate) {
    String id = findId(certificate);
    if (id == null) return null;
    String name = id.startsWith(namespace) ? id.substring(namespace.length()) : "";
    return new Peer(id, name.isEmpty() || name.contains("/") ? null : name);
  }

  /** The SPIFFE ID of a certificate; one with several URIs is not valid (X509-SVID, 5.2). */
  private static String findId(X509Certificate certificate) {
    try {
      if (certificate.getSubjectAlternativeNames() == null) return null;
      // 6 is the type of a URI (RFC 5280, GeneralName).
      List<String> uris = certificate.getSubjectAlternativeNames().stream().filter(name -> name.get(0).equals(6)).map(name -> (String) name.get(1)).toList();
      return uris.size() == 1 && uris.getFirst().startsWith("spiffe://") ? uris.getFirst() : null;
    } catch (CertificateParsingException error) {
      return null;
    }
  }
}
`;

const buildFilterJava = (packageName: string, frontDoor: string | undefined): string => `package ${packageName}.spire;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.server.resource.InvalidBearerTokenException;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.security.oauth2.server.resource.web.BearerTokenAuthenticationEntryPoint;
import org.springframework.security.web.authentication.preauth.PreAuthenticatedAuthenticationToken;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Reads the caller off the certificate of the connection and the token together. A service needs no token, and a token that
 * names a calling service counts only on a connection with the certificate of that service. Made by the security
 * configuration and no bean, else it would run a second time outside of it. The X.509 login of Spring Security does not fit:
 * it adds the rights of the certificate to those of the token, so a user would have the rights of the service that passes
 * the token on.
 */
public class CallerFilter extends OncePerRequestFilter {
  private static final String SERVICE = "SERVICE_";

  private final SpireIdentity identity;

  public CallerFilter(SpireIdentity identity) {
    this.identity = identity;
  }

  @Override
  protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain) throws ServletException, IOException {
    SpireIdentity.Peer peer = identity.readPeer(request);
    Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
    if (authentication == null) {
      if (peer != null && peer.name() != null${frontDoor === undefined ? '' : ' && !identity.isFrontDoor(peer)'}) {
        authenticate(new PreAuthenticatedAuthenticationToken(peer.name(), peer.id(), List.of(new SimpleGrantedAuthority(SERVICE + peer.name()))));
      }
    } else if (identity.isEnabled() && authentication instanceof JwtAuthenticationToken caller) {
      String service = caller.getAuthorities().stream().map(GrantedAuthority::getAuthority).filter(name -> name.startsWith(SERVICE)).findFirst().orElse(null);
      if (service != null) {
        String name = service.substring(SERVICE.length());
        if (peer == null || !(name.equals(peer.id()) || name.equals(peer.name()))) {
          SecurityContextHolder.clearContext();
          new BearerTokenAuthenticationEntryPoint().commence(request, response, new InvalidBearerTokenException("The token names another service than the certificate"));
          return;
        }
        authenticate(new JwtAuthenticationToken(caller.getToken(), readAuthorities(caller, peer), caller.getName()));
      }
    }
    chain.doFilter(request, response);
  }

  private static void authenticate(Authentication authentication) {
    SecurityContext context = SecurityContextHolder.createEmptyContext();
    context.setAuthentication(authentication);
    SecurityContextHolder.setContext(context);
  }

  private ${frontDoor === undefined ? 'static ' : ''}List<GrantedAuthority> readAuthorities(JwtAuthenticationToken caller, SpireIdentity.Peer peer) {
    List<GrantedAuthority> authorities = new ArrayList<>();
${
  frontDoor === undefined
    ? ''
    : `    if (identity.isFrontDoor(peer)) {
      // The call counts as one of the user, with the roles of the user.
      if (caller.getToken().getClaims().get("roles") instanceof List<?> roles) {
        for (Object role : roles) {
          if (role instanceof String name) authorities.add(new SimpleGrantedAuthority("ROLE_" + name));
        }
      }
      return authorities;
    }
`
}    for (GrantedAuthority authority : caller.getAuthorities()) {
      if (!authority.getAuthority().startsWith(SERVICE)) authorities.add(authority);
    }
    if (peer.name() != null) authorities.add(new SimpleGrantedAuthority(SERVICE + peer.name()));
    return authorities;
  }
}
`;

// Tomcat and the bundle of Spring Boot load a renewed certificate by themselves.
const BUNDLE_YAML = `  ssl:
    bundle:
      pem:
        # The certificate SPIRE gives the pod of this service; the SPIFFE helper beside it renews the files.
        spire:
          # Without SPIRE there are no files to watch, and watching them would stop the start.
          reload-on-update: \${SPIFFE_MTLS:on}
          keystore:
            certificate: file:\${SPIFFE_CERT_DIR:/certs/spiffe}/fullchain.pem
            private-key: file:\${SPIFFE_CERT_DIR:/certs/spiffe}/privkey.pem
          truststore:
            certificate: file:\${SPIFFE_CERT_DIR:/certs/spiffe}/bundle.pem
`;

const SERVER_YAML = `  ssl:
    # SPIFFE_MTLS=off is for a machine without SPIRE only: plain HTTP, and no service can tell who calls it.
    enabled: \${SPIFFE_MTLS:on}
    bundle: spire
    # A caller without a certificate gets in, for the public routes: who may call a route is decided there.
    client-auth: want
`;

const buildSecurityEdits = (packageName: string): [string, string][] => [
  ['import jakarta.servlet.DispatcherType;\n', `import ${packageName}.spire.CallerFilter;\nimport ${packageName}.spire.SpireIdentity;\nimport jakarta.servlet.DispatcherType;\n`],
  ['securityFilterChain(HttpSecurity http)', 'securityFilterChain(HttpSecurity http, SpireIdentity identity)'],
  [
    '        // No session and no cookie: nothing a foreign page could send along.\n',
    `        // A service needs no token: its certificate names it. A token that names a service has to name the same one.
        .addFilterAfter(new CallerFilter(identity), BearerTokenAuthenticationFilter.class)
        // No session and no cookie: nothing a foreign page could send along.
`,
  ],
];

/** The issuer is asked for its keys with the certificate of the service. */
const buildIssuerEdits = (packageName: string): [string, string][] => [
  ['import java.io.ByteArrayInputStream;\n', `import ${packageName}.spire.SpireClientContext;\nimport java.io.ByteArrayInputStream;\n`],
  ['issuerClient()', 'issuerClient(SpireClientContext spire)'],
  ['HttpClient.newBuilder().connectTimeout(TIMEOUT).version(HttpClient.Version.HTTP_1_1).build()', 'spire.secure(HttpClient.newBuilder().connectTimeout(TIMEOUT).version(HttpClient.Version.HTTP_1_1)).build()'],
];

const RESOURCES = 'src/main/resources/application.yml';

const SECURITY = '/security/SecurityConfiguration.java';
const CLIENTS = '/clients/ServiceClientConfiguration.java';

/** The package of an app, its folder, and what this plugin has to change there; undefined where the app neither checks its callers nor calls others. */
async function readSources(ctx: PluginContext, app: App): Promise<{ folder: string; packageName: string; isChecked: boolean; isCalling: boolean } | undefined> {
  const paths = await ctx.workspace.list(`${app.dir}/src/main/java`);
  const [security, clients] = [SECURITY, CLIENTS].map((end) => paths.find((path) => path.endsWith(end)));
  const known = security ?? clients;
  if (known === undefined) return undefined;
  // The package of that class without its last part: `package app.orders.security;`.
  const packageName = /^package (\S+)\.\w+;$/m.exec((await ctx.workspace.read(known))!)?.[1];
  if (packageName === undefined) throw new Error(`${known} is in no package of its own`);
  return { folder: known.slice(0, -(security === undefined ? CLIENTS : SECURITY).length), packageName, isChecked: security !== undefined, isCalling: clients !== undefined };
}

export const isSpringBootApp = async (ctx: PluginContext, app: App): Promise<boolean> => (await ctx.workspace.read(`${app.dir}/pom.xml`))?.includes('spring-boot-starter-parent') === true;

export async function writeSpringBoot(ctx: PluginContext, app: App): Promise<void> {
  await editFile(ctx, `${app.dir}/${RESOURCES}`, [
    ['  jackson:\n', `${BUNDLE_YAML}  jackson:\n`],
    ['  port: ${PORT:8080}\n', `  port: \${PORT:8080}\n${SERVER_YAML}`],
  ]);
  const sources = await readSources(ctx, app);
  let isUserNamed = false;
  if (sources !== undefined) {
    const { folder, packageName, isChecked, isCalling } = sources;
    await ctx.workspace.write(`${folder}/spire/SpireClientContext.java`, buildClientContextJava(packageName));
    if (isChecked) {
      await ctx.workspace.write(`${folder}/spire/SpireIdentity.java`, buildIdentityJava(packageName, app.frontDoor));
      await ctx.workspace.write(`${folder}/spire/CallerFilter.java`, buildFilterJava(packageName, app.frontDoor));
      await editFile(ctx, `${folder}${SECURITY}`, buildSecurityEdits(packageName));
      await editFile(ctx, `${folder}/security/IssuerClientConfiguration.java`, buildIssuerEdits(packageName));
    }
    if (isCalling) isUserNamed = await writeClients(ctx, app, folder, packageName);
  }
  await writeSwitch(ctx, app, isUserNamed ? ['AUTH_CLIENT_SECRET'] : ['AUTH_CLIENT_SECRET', 'AUTH_TOKEN_URL']);
}
