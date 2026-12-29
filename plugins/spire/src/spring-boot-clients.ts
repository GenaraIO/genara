import { HELPERS, type PluginContext } from '@genara-io/plugin-sdk';
import { type App, editFile } from './edit.js';

/** `spire/SpireClientContext.java`, in every app that calls the issuer or other services. */
export const buildClientContextJava = (packageName: string): string => `package ${packageName}.spire;

import java.io.IOException;
import java.net.http.HttpClient;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import java.util.Collections;
import javax.net.ssl.KeyManager;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLContextSpi;
import javax.net.ssl.SSLEngine;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLServerSocketFactory;
import javax.net.ssl.SSLSessionContext;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.TrustManagerFactory;
import javax.net.ssl.X509TrustManager;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ssl.SslBundle;
import org.springframework.boot.ssl.SslBundles;
import org.springframework.stereotype.Component;

/** Shows the certificate of this service in the calls it makes, to other services and to the issuer of the tokens. */
@Component
public class SpireClientContext {
  private final SSLContext context;

  SpireClientContext(SslBundles bundles, @Value("\${server.ssl.enabled}") boolean isEnabled) throws GeneralSecurityException, IOException {
    if (!isEnabled) {
      context = null;
      return;
    }
    CurrentContext current = new CurrentContext(buildContext(bundles.getBundle("spire")));
    bundles.addBundleUpdateHandler("spire", renewed -> {
      try {
        current.context = buildContext(renewed);
      } catch (GeneralSecurityException | IOException error) {
        throw new IllegalStateException("The renewed certificate of SPIRE cannot be used to call other services", error);
      }
    });
    context = new SSLContext(current, current.context.getProvider(), current.context.getProtocol()) {};
  }

  /** Leaves the client as it is on a machine without SPIRE, with SPIFFE_MTLS=off. */
  public HttpClient.Builder secure(HttpClient.Builder client) {
    return context == null ? client : client.sslContext(context);
  }

  private static SSLContext buildContext(SslBundle bundle) throws GeneralSecurityException, IOException {
    SSLContext context = SSLContext.getInstance("TLS");
    context.init(bundle.getManagers().getKeyManagers(), trustAuthorities(bundle), null);
    return context;
  }

  /** SPIRE and the public authorities: the issuer may be a service of the cluster or a provider on the internet. */
  private static TrustManager[] trustAuthorities(SslBundle bundle) throws GeneralSecurityException, IOException {
    // A store of its own: the server checks its callers with that of the bundle, and there only SPIRE counts.
    KeyStore trusted = KeyStore.getInstance(KeyStore.getDefaultType());
    trusted.load(null, null);
    KeyStore spire = bundle.getStores().getTrustStore();
    for (String alias : Collections.list(spire.aliases())) trusted.setCertificateEntry("spire-" + alias, spire.getCertificate(alias));
    int count = 0;
    for (TrustManager manager : buildTrustManagers(null)) {
      if (!(manager instanceof X509TrustManager authorities)) continue;
      for (X509Certificate authority : authorities.getAcceptedIssuers()) trusted.setCertificateEntry("public-" + count++, authority);
    }
    return buildTrustManagers(trusted);
  }

  private static TrustManager[] buildTrustManagers(KeyStore trusted) throws GeneralSecurityException {
    TrustManagerFactory factory = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
    factory.init(trusted);
    return factory.getTrustManagers();
  }

  /** Gives every new connection the certificate as it is then: SPIRE renews it every hour or sooner. */
  private static final class CurrentContext extends SSLContextSpi {
    private volatile SSLContext context;

    CurrentContext(SSLContext context) {
      this.context = context;
    }

    @Override
    protected void engineInit(KeyManager[] keys, TrustManager[] trust, SecureRandom random) {
      throw new UnsupportedOperationException("The certificate comes from SPIRE");
    }

    @Override
    protected SSLEngine engineCreateSSLEngine() {
      return context.createSSLEngine();
    }

    @Override
    protected SSLEngine engineCreateSSLEngine(String host, int port) {
      return context.createSSLEngine(host, port);
    }

    @Override
    protected SSLSocketFactory engineGetSocketFactory() {
      return context.getSocketFactory();
    }

    @Override
    protected SSLServerSocketFactory engineGetServerSocketFactory() {
      return context.getServerSocketFactory();
    }

    @Override
    protected SSLSessionContext engineGetServerSessionContext() {
      return context.getServerSessionContext();
    }

    @Override
    protected SSLSessionContext engineGetClientSessionContext() {
      return context.getClientSessionContext();
    }

    @Override
    protected SSLParameters engineGetDefaultSSLParameters() {
      return context.getDefaultSSLParameters();
    }

    @Override
    protected SSLParameters engineGetSupportedSSLParameters() {
      return context.getSupportedSSLParameters();
    }
  }
}
`;

/** `clients/TokenConfiguration.java` of an app that makes calls for its users; `hasOwnCalls`: it makes others as itself. */
const buildTokensJava = (packageName: string, clientId: string, audiences: string, hasOwnCalls: boolean): string => `package ${packageName}.clients;

import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.converter.FormHttpMessageConverter;
import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.client.AuthorizedClientServiceOAuth2AuthorizedClientManager;
import org.springframework.security.oauth2.client.OAuth2AuthorizedClient;
import org.springframework.security.oauth2.client.OAuth2AuthorizedClientManager;
import org.springframework.security.oauth2.client.OAuth2AuthorizedClientService;
import org.springframework.security.oauth2.client.TokenExchangeOAuth2AuthorizedClientProvider;
import org.springframework.security.oauth2.client.endpoint.RestClientTokenExchangeTokenResponseClient;
import org.springframework.security.oauth2.client.http.OAuth2ErrorResponseErrorHandler;
import org.springframework.security.oauth2.client.registration.ClientRegistration;
import org.springframework.security.oauth2.client.registration.InMemoryClientRegistrationRepository;
import org.springframework.security.oauth2.client.web.client.support.OAuth2RestClientHttpServiceGroupConfigurer;
import org.springframework.security.oauth2.core.AuthorizationGrantType;
import org.springframework.security.oauth2.core.ClientAuthenticationMethod;
import org.springframework.security.oauth2.core.OAuth2AccessToken;
import org.springframework.security.oauth2.core.http.converter.OAuth2AccessTokenResponseHttpMessageConverter;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.util.Assert;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;

/**
 * The tokens this service shows to other services beside its certificate, each good for one of them only. In a request of a
 * user the token of the user is exchanged: the new one names the user and, in {@code act}, this service. Else there is
 * none: the certificate says who calls.${hasOwnCalls ? ' The calls that name {@link #ITSELF} never get one: only functions make them.' : ''}
 */
@Configuration
class TokenConfiguration {
${hasOwnCalls ? '  /** Before the name of the other service: this service calls as itself, whoever is waiting. */\n  static final String ITSELF = "itself:";\n\n' : ''}  /** The name of this service at the issuer. */
  private static final String CLIENT_ID = "${clientId}";
  private static final List<String> AUDIENCES = List.of(${audiences});

  private final String tokenUrl;

  TokenConfiguration(@Value("\${AUTH_TOKEN_URL}") String tokenUrl) {
    Assert.hasText(tokenUrl, "AUTH_TOKEN_URL is not set: this service exchanges the tokens of its callers there");
    this.tokenUrl = tokenUrl;
  }

  @Bean
  OAuth2RestClientHttpServiceGroupConfigurer serviceTokens(RestClient.Builder client) {
    RestClient issuer = client
        .configureMessageConverters(converters -> converters.addCustomConverter(new FormHttpMessageConverter()).addCustomConverter(new OAuth2AccessTokenResponseHttpMessageConverter()))
        .defaultStatusHandler(new OAuth2ErrorResponseErrorHandler())
        .build();
    OAuth2AuthorizedClientManager tokens = buildTokens(issuer);
    return OAuth2RestClientHttpServiceGroupConfigurer.from(request -> isUser(request.getPrincipal())${hasOwnCalls ? ' && !request.getClientRegistrationId().startsWith(ITSELF)' : ''} ? tokens.authorize(request) : null);
  }

  /** The token of a service alone names itself in {@code client_id} (RFC 9068, 2.2). */
  private static boolean isUser(Authentication caller) {
    if (!(caller instanceof JwtAuthenticationToken known)) return false;
    Jwt token = known.getToken();
    return token.getClaims().get("act") != null || !token.getSubject().equals(token.getClaims().get("client_id"));
  }

  /** Trades the token of a user for one that is good for the other service (RFC 8693). */
  private OAuth2AuthorizedClientManager buildTokens(RestClient issuer) {
    RestClientTokenExchangeTokenResponseClient requests = new RestClientTokenExchangeTokenResponseClient();
    requests.setRestClient(issuer);
    requests.addParametersConverter(grant -> MultiValueMap.fromSingleValue(Map.of("audience", grant.getClientRegistration().getRegistrationId())));
    TokenExchangeOAuth2AuthorizedClientProvider provider = new TokenExchangeOAuth2AuthorizedClientProvider();
    provider.setAccessTokenResponseClient(requests);
    // As an access token, which is what it is: Spring names the type of its Jwt "jwt", which not every issuer takes here.
    provider.setSubjectTokenResolver(context -> {
      Jwt token = ((JwtAuthenticationToken) context.getPrincipal()).getToken();
      return new OAuth2AccessToken(OAuth2AccessToken.TokenType.BEARER, token.getTokenValue(), token.getIssuedAt(), token.getExpiresAt());
    });
    AuthorizedClientServiceOAuth2AuthorizedClientManager manager =
        new AuthorizedClientServiceOAuth2AuthorizedClientManager(new InMemoryClientRegistrationRepository(buildRegistrations()), new RequestTokens());
    manager.setAuthorizedClientProvider(provider);
    return manager;
  }

  /** One per service this one calls, under the name it has as an audience. No secret: the issuer knows this service by its certificate (RFC 8705). */
  private List<ClientRegistration> buildRegistrations() {
    return AUDIENCES.stream()
        .map(audience -> ClientRegistration.withRegistrationId(audience)
            .authorizationGrantType(AuthorizationGrantType.TOKEN_EXCHANGE)
            .clientAuthenticationMethod(ClientAuthenticationMethod.TLS_CLIENT_AUTH)
            .tokenUri(tokenUrl)
            .clientId(CLIENT_ID)
            .build())
        .toList();
  }

  /**
   * Keeps an exchanged token for the request it was made in, and outside of one not at all. The stores of Spring keep it by
   * the name of the user: a token with fewer rights would then go on with the rights of an earlier one.
   */
  private static final class RequestTokens implements OAuth2AuthorizedClientService {

    @Override
    @SuppressWarnings("unchecked")
    public <T extends OAuth2AuthorizedClient> T loadAuthorizedClient(String audience, String user) {
      RequestAttributes request = RequestContextHolder.getRequestAttributes();
      return request == null ? null : (T) request.getAttribute(buildKey(audience), RequestAttributes.SCOPE_REQUEST);
    }

    @Override
    public void saveAuthorizedClient(OAuth2AuthorizedClient client, Authentication user) {
      RequestAttributes request = RequestContextHolder.getRequestAttributes();
      if (request != null) request.setAttribute(buildKey(client.getClientRegistration().getRegistrationId()), client, RequestAttributes.SCOPE_REQUEST);
    }

    @Override
    public void removeAuthorizedClient(String audience, String user) {
      RequestAttributes request = RequestContextHolder.getRequestAttributes();
      if (request != null) request.removeAttribute(buildKey(audience), RequestAttributes.SCOPE_REQUEST);
    }

    private static String buildKey(String audience) {
      return RequestTokens.class.getName() + "." + audience;
    }
  }
}
`;

// The services the tokens are for, in the file of genara/spring-boot: `AUDIENCES = List.of("orders", "billing");`.
const AUDIENCES = / AUDIENCES = List\.of\((.*)\);/;

// What says that a client sends a token: the annotation of the interface, and its import.
const TOKEN_ANNOTATION = /^@ClientRegistrationId\(.*\)\n/m;
const TOKEN_IMPORT = /^import org\.springframework\.security\.oauth2\.client\.annotation\.ClientRegistrationId;\n/m;

/** Takes the tokens out of an app that makes no call for a user: its certificate alone says who calls. */
async function dropTokens(ctx: PluginContext, app: App, folder: string): Promise<void> {
  await ctx.workspace.delete(`${folder}/TokenConfiguration.java`);
  for (const path of await ctx.workspace.list(folder)) {
    const source = (await ctx.workspace.read(path)) ?? '';
    if (TOKEN_ANNOTATION.test(source)) await ctx.workspace.write(path, source.replace(TOKEN_ANNOTATION, '').replace(TOKEN_IMPORT, ''));
  }
  await editFile(ctx, `${folder}/ServiceClientConfiguration.java`, [
    ['import org.springframework.security.oauth2.core.OAuth2AuthorizationException;\n', ''],
    ['      } catch (OAuth2AuthorizationException error) {\n        throw new ServiceCallException(service, "the issuer gave no token for it", null, null, error);\n', ''],
  ]);
  await editFile(ctx, `${app.dir}/pom.xml`, [
    ['    <dependency>\n      <groupId>org.springframework.security</groupId>\n      <artifactId>spring-security-oauth2-client</artifactId>\n    </dependency>\n', ''],
  ]);
}

/** Lets the calls to other services show the certificate, and the token exchange as well; `sources` is the folder of the package. Says whether a call goes on for a user. */
export async function writeClients(ctx: PluginContext, app: App, sources: string, packageName: string): Promise<boolean> {
  const folder = `${sources}/clients`;
  await editFile(ctx, `${folder}/ServiceClientConfiguration.java`, [
    [`package ${packageName}.clients;\n\n`, `package ${packageName}.clients;\n\nimport ${packageName}.spire.SpireClientContext;\n`],
    ['ClientHttpRequestFactoryBuilderCustomizer<JdkClientHttpRequestFactoryBuilder> httpClient() {', 'ClientHttpRequestFactoryBuilderCustomizer<JdkClientHttpRequestFactoryBuilder> httpClient(SpireClientContext spire) {'],
    ['client -> client.version(HttpClient.Version.HTTP_1_1)', 'client -> spire.secure(client.version(HttpClient.Version.HTTP_1_1))'],
  ]);
  const tokens = await ctx.workspace.read(`${folder}/TokenConfiguration.java`);
  if (tokens === null) return false;
  // Without a call for a user genara/spring-boot writes no exchange, also in an app that checks its callers.
  if (!tokens.includes('TokenExchangeOAuth2AuthorizedClientProvider')) {
    await dropTokens(ctx, app, folder);
    return false;
  }
  const audiences = AUDIENCES.exec(tokens)?.[1];
  if (audiences === undefined) throw new Error(`${folder}/TokenConfiguration.java names no audiences`);
  await ctx.workspace.write(`${folder}/TokenConfiguration.java`, buildTokensJava(packageName, HELPERS.kebab(app.name), audiences, tokens.includes(' ITSELF = ')));
  return true;
}
