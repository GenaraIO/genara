import { buildEnumNames } from './enums';
import { buildKebabName, buildMemberName, buildTypeName, formatCommentText, formatStringLiteral } from './java';
import { buildHandlerNames, buildPathTemplate, buildReturnType, buildTypeReference, findPathEnum, listPathEnums, type Spec, type SpecEndpoint } from './render';
import { actsAlone, type ServiceCalls } from './service-calls.js';

/** The interface for the calls to one service; `group` is the name Spring keeps its settings under. */
export type ServiceClient = { className: string; group: string; calls: ServiceCalls };

/** An interface per called service; two services whose names differ in spelling only get a number. */
export function planClients(calls: ServiceCalls[]): ServiceClient[] {
  const taken = new Set<string>();
  return calls.map((entry) => {
    const base = buildKebabName(entry.service);
    let group = base;
    for (let count = 2; taken.has(group); count++) group = `${base}-${count}`;
    taken.add(group);
    return { className: `${buildTypeName(group)}Client`, group, calls: entry };
  });
}

export const listAudiences = (clients: ServiceClient[]): string[] => [...new Set(clients.flatMap(({ calls }) => calls.audience ?? []))].sort();

/** The starter with the client itself, and what gets the tokens: the library alone, since the starter around it closes every route of a service without a check. */
export const buildClientDependencies = (hasTokens: boolean): string => `    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-restclient</artifactId>
    </dependency>
${
  hasTokens
    ? `    <dependency>
      <groupId>org.springframework.security</groupId>
      <artifactId>spring-security-oauth2-client</artifactId>
    </dependency>
`
    : ''
}`;

/** The settings below `spring:`; a redirect is not followed, since the token would go along. */
export const buildClientSettings = (clients: ServiceClient[]): string[] => [
  '  http:',
  '    clients:',
  '      connect-timeout: 10s',
  '      read-timeout: 10s',
  '      redirects: dont-follow',
  '    serviceclient:',
  ...clients.flatMap(({ group, calls }) => [`      ${group}:`, `        base-url: \${${calls.urlKey}}`]),
];

const EXCHANGES: Record<string, string> = { GET: 'GetExchange', POST: 'PostExchange', PUT: 'PutExchange', PATCH: 'PatchExchange', DELETE: 'DeleteExchange' };
const FORM = 'application/x-www-form-urlencoded';

/** A parameter whose fields become pairs: a record by its own type, anything else as pairs of text. */
const buildFieldsParameter = (spec: Spec, dataTypeId: string, annotation: string, fallback: string, name: string): string => {
  const isRecord = spec.dataTypes[dataTypeId] !== undefined && spec.dataTypes[dataTypeId].isPredefined !== true;
  return isRecord ? `@${annotation} ${buildTypeReference(spec, dataTypeId)} ${name}` : `@${fallback} Map<String, String> ${name}`;
};

function renderCall(spec: Spec, endpointId: string, endpoint: SpecEndpoint, methodName: string, prefix: string, tokenAnnotation?: string): string {
  const { path, names } = buildPathTemplate(endpoint.path);
  // A path parameter may be called "body" or "query" too; javac allows each name once per method.
  const taken = new Set<string>();
  const claim = (name: string): string => {
    let unique = name;
    while (taken.has(unique)) unique = `${unique}_`;
    taken.add(unique);
    return unique;
  };
  const parameters = names.map((name) => {
    const field = findPathEnum(spec, endpoint, name);
    return `@PathVariable(${formatStringLiteral(name)}) ${field === undefined ? 'String' : buildEnumNames(spec).get(field.enumId!)!} ${claim(buildMemberName(name, 'path'))}`;
  });
  if (endpoint.queryParamDatatypeId) parameters.push(buildFieldsParameter(spec, endpoint.queryParamDatatypeId, 'ModelAttribute', 'RequestParam', claim('query')));
  if (endpoint.headerDatatypeId) parameters.push(buildFieldsParameter(spec, endpoint.headerDatatypeId, 'RequestHeader', 'RequestHeader', claim('headers')));
  if (endpoint.formDatatypeId) parameters.push(buildFieldsParameter(spec, endpoint.formDatatypeId, 'RequestBody', 'RequestParam', claim('form')));
  if (endpoint.bodyDatatypeId) parameters.push(`@RequestBody ${buildTypeReference(spec, endpoint.bodyDatatypeId)} ${claim('body')}`);

  const url = [prefix, path].filter((part) => part !== '').join('/');
  const exchange = EXCHANGES[endpoint.method];
  const attributes = [
    ...(exchange === undefined ? [`method = "${endpoint.method}"`] : []),
    ...(url === '' ? [] : [`url = ${formatStringLiteral(`/${url}`)}`]),
    ...(endpoint.formDatatypeId ? [`contentType = "${FORM}"`] : []),
  ];
  const isUrlOnly = attributes.length === 1 && url !== '';
  const text = isUrlOnly ? attributes[0]!.slice('url = '.length) : attributes.join(', ');
  return [
    ...(endpoint.description ? [`  /** ${formatCommentText(endpoint.description)} */`] : []),
    ...(tokenAnnotation === undefined ? [] : [`  ${tokenAnnotation}`]),
    `  @${exchange ?? 'HttpExchange'}${text === '' ? '' : `(${text})`}`,
    `  ${buildReturnType(spec, endpointId).type} ${methodName}(${parameters.join(', ')});`,
  ].join('\n');
}

// The classes a method may name; only those that one does are imported.
const CALL_IMPORTS = [
  'java.math.BigDecimal',
  'java.time.LocalDate',
  'java.util.List',
  'java.util.Map',
  'org.springframework.security.oauth2.client.annotation.ClientRegistrationId',
  ...['ModelAttribute', 'PathVariable', 'RequestBody', 'RequestHeader', 'RequestParam'].map((name) => `org.springframework.web.bind.annotation.${name}`),
  ...['DeleteExchange', 'GetExchange', 'HttpExchange', 'PatchExchange', 'PostExchange', 'PutExchange'].map((name) => `org.springframework.web.service.annotation.${name}`),
];

/** The annotation that says which token goes along; `isOwn`: one of this service itself, whoever is waiting. */
const buildTokenAnnotation = (audience: string, isOwn: boolean): string => `@ClientRegistrationId(${isOwn ? 'TokenConfiguration.ITSELF + ' : ''}${formatStringLiteral(audience)})`;

function renderClient(spec: Spec, { className, calls }: ServiceClient, packageName: string, hasModels: boolean, isUserNamed: boolean): string {
  const names = buildHandlerNames(calls.all.map(({ id }) => [id, spec.endpoints[id]!]));
  const { audience, forUser } = calls;
  const isOwn = isUserNamed && forUser.size === 0;
  const methods = calls.called.map(({ id }) =>
    renderCall(spec, id, spec.endpoints[id]!, names.get(id)!, calls.prefix, audience !== undefined && isUserNamed && !isOwn && !forUser.has(id) ? buildTokenAnnotation(audience, true) : undefined),
  );
  const body = [...(audience === undefined ? [] : [buildTokenAnnotation(audience, isOwn)]), `public interface ${className} {`, '', methods.join('\n\n'), '}', ''].join('\n');
  // The class name as a whole word of the code.
  const used = CALL_IMPORTS.filter((name) => new RegExp(`\\b${name.split('.').at(-1)}\\b`).test(body));
  const enums = [...new Set(calls.called.flatMap(({ id }) => listPathEnums(spec, spec.endpoints[id]!).map((field) => buildEnumNames(spec).get(field.enumId!)!)))].sort();
  return [
    `package ${packageName}.clients;`,
    '',
    ...enums.map((name) => `import ${packageName}.enums.${name};`),
    ...(hasModels ? [`import ${packageName}.model.*;`] : []),
    ...used.map((name) => `import ${name};`),
    '',
    `/** Calls ${formatCommentText(calls.service)}, only the routes the model connects this service with. A call that fails throws {@link ServiceCallException}. */`,
    body,
  ].join('\n');
}

const renderException = (packageName: string): string => `package ${packageName}.clients;

import org.springframework.http.HttpStatus;
import org.springframework.web.ErrorResponseException;

/**
 * A call to another service that failed: the status and the text it answered, both null when it said nothing. A route that
 * lets the exception through answers 502 and tells its caller no more than that.
 */
public class ServiceCallException extends ErrorResponseException {
  private final String service;
  private final String reason;
  private final Integer answeredStatus;
  private final String answer;

  public ServiceCallException(String service, String reason, Integer answeredStatus, String answer, Throwable cause) {
    super(HttpStatus.BAD_GATEWAY, cause);
    this.service = service;
    this.reason = reason;
    this.answeredStatus = answeredStatus;
    this.answer = answer;
  }

  @Override
  public String getMessage() {
    return service + ": " + reason;
  }

  public String getService() {
    return service;
  }

  public Integer getAnsweredStatus() {
    return answeredStatus;
  }

  public String getAnswer() {
    return answer;
  }
}
`;

const renderResolver = (packageName: string): string => `package ${packageName}.clients;

import java.util.List;
import java.util.Map;
import org.springframework.core.MethodParameter;
import org.springframework.http.MediaType;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.service.invoker.HttpRequestValues;
import org.springframework.web.service.invoker.HttpServiceArgumentResolver;
import tools.jackson.databind.json.JsonMapper;

/**
 * Sends the fields of a record under their names in JSON: as query with {@code @ModelAttribute}, as headers with
 * {@code @RequestHeader}, as form with {@code @RequestBody}. A list gives one pair per item, a missing value none.
 */
class RecordArgumentResolver implements HttpServiceArgumentResolver {
  private final JsonMapper mapper;

  RecordArgumentResolver(JsonMapper mapper) {
    this.mapper = mapper;
  }

  @Override
  public boolean resolve(Object argument, MethodParameter parameter, HttpRequestValues.Builder values) {
    if (!parameter.getParameterType().isRecord()) return false;
    if (parameter.hasParameterAnnotation(ModelAttribute.class)) {
      readPairs(argument).forEach((name, items) -> values.addRequestParameter(name, items.toArray(String[]::new)));
      return true;
    }
    if (parameter.hasParameterAnnotation(RequestHeader.class)) {
      readPairs(argument).forEach((name, items) -> values.addHeader(name, items.toArray(String[]::new)));
      return true;
    }
    if (parameter.hasParameterAnnotation(RequestBody.class) && MediaType.APPLICATION_FORM_URLENCODED.equals(values.getContentType())) {
      values.setBodyValue(readPairs(argument));
      return true;
    }
    return false;
  }

  private MultiValueMap<String, String> readPairs(Object fields) {
    MultiValueMap<String, String> pairs = new LinkedMultiValueMap<>();
    if (fields == null) return pairs;
    Map<?, ?> values = mapper.convertValue(fields, Map.class);
    values.forEach((name, value) -> {
      for (Object item : value instanceof List<?> list ? list : List.of(value)) {
        if (item != null) pairs.add(name.toString(), item.toString());
      }
    });
    return pairs;
  }
}
`;

const renderConfiguration = (clients: ServiceClient[], packageName: string, hasResolver: boolean, hasPathEnums: boolean): string => `package ${packageName}.clients;

${hasPathEnums ? `import ${packageName}.enums.ModelEnum;\n` : ''}import com.fasterxml.jackson.annotation.JsonInclude;
import java.lang.reflect.Method;
import java.net.http.HttpClient;
import java.util.List;
import java.util.function.Supplier;
import org.springframework.boot.http.client.JdkClientHttpRequestFactoryBuilder;
import org.springframework.boot.http.client.autoconfigure.ClientHttpRequestFactoryBuilderCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.MethodParameter;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.core.env.Environment;
${hasPathEnums ? 'import org.springframework.format.support.DefaultFormattingConversionService;\n' : ''}import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter;
${listAudiences(clients).length > 0 ? 'import org.springframework.security.oauth2.core.OAuth2AuthorizationException;\n' : ''}import org.springframework.util.Assert;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.client.support.RestClientHttpServiceGroupConfigurer;
import org.springframework.web.service.invoker.HttpExchangeAdapter;
import org.springframework.web.service.invoker.HttpExchangeAdapterDecorator;
import org.springframework.web.service.invoker.HttpRequestValues;
import org.springframework.web.service.registry.ImportHttpServices;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

/** The calls to other services. Their addresses and timeouts stand in application.yml, and a class takes a client in its constructor. */
@Configuration
${clients.map(({ group, className }) => `@ImportHttpServices(group = "${group}", types = ${className}.class)\n`).join('')}class ServiceClientConfiguration {

  /** The HTTP client of every call that leaves this service, to other services and to the issuer. */
  @Bean
  ClientHttpRequestFactoryBuilderCustomizer<JdkClientHttpRequestFactoryBuilder> httpClient() {
    // Over plain HTTP the client would ask to change to HTTP/2 first, which some servers answer by dropping the body.
    return requests -> requests.withHttpClientCustomizer(client -> client.version(HttpClient.Version.HTTP_1_1));
  }

  @Bean
  RestClientHttpServiceGroupConfigurer serviceClients(JsonMapper json, Environment settings) {
    // A service may add a field to its answers before this one knows it.
    JsonMapper mapper = json.rebuild()
        .disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
        .changeDefaultPropertyInclusion(values -> values.withValueInclusion(JsonInclude.Include.NON_NULL))
        .build();
${hasPathEnums ? `    // Spring alone would put the name of the constant into a path.
    DefaultFormattingConversionService texts = new DefaultFormattingConversionService();
    texts.addConverter(ModelEnum.class, String.class, ModelEnum::toString);
` : ''}    return groups -> groups.forEachGroup((group, client, factory) -> {
      // Spring Boot takes an address with an unset variable as it stands: better no start than no call.
      String address = "spring.http.serviceclient." + group.name() + ".base-url";
      Assert.hasText(settings.getRequiredProperty(address), () -> address + " is empty: the variable it names is not set");
      client.configureMessageConverters(converters -> converters.withJsonConverter(new JacksonJsonHttpMessageConverter(mapper)));
      client.defaultStatusHandler(HttpStatusCode::is3xxRedirection, (request, response) -> {
        throw new RestClientResponseException("not followed", response.getStatusCode(), response.getStatusText(), response.getHeaders(), new byte[0], null);
      });
${hasPathEnums ? '      factory.conversionService(texts);\n' : ''}${hasResolver ? '      factory.customArgumentResolver(new RecordArgumentResolver(mapper));\n' : ''}      factory.httpRequestValuesProcessor(ServiceClientConfiguration::checkPath);
      factory.exchangeAdapterDecorator(adapter -> new ServiceAdapter(group.name(), adapter));
    });
  }

  /** An empty value, "." or ".." would lead to another route. */
  private static void checkPath(Method method, MethodParameter[] parameters, Object[] arguments, HttpRequestValues.Builder values) {
    for (int index = 0; index < parameters.length; index++) {
      if (parameters[index].hasParameterAnnotation(PathVariable.class) && List.of("", ".", "..").contains(String.valueOf(arguments[index]))) {
        throw new IllegalArgumentException("\\"" + arguments[index] + "\\" cannot stand in a path");
      }
    }
  }

  /** Every way a call can fail is one exception. */
  private static final class ServiceAdapter extends HttpExchangeAdapterDecorator {
    private final String service;

    ServiceAdapter(String service, HttpExchangeAdapter adapter) {
      super(adapter);
      this.service = service;
    }

    @Override
    public void exchange(HttpRequestValues values) {
      call(values, () -> super.exchangeForBodilessEntity(values));
    }

    @Override
    public HttpHeaders exchangeForHeaders(HttpRequestValues values) {
      return call(values, () -> super.exchangeForHeaders(values));
    }

    @Override
    public <T> T exchangeForBody(HttpRequestValues values, ParameterizedTypeReference<T> type) {
      return call(values, () -> super.exchangeForBody(values, type));
    }

    @Override
    public ResponseEntity<Void> exchangeForBodilessEntity(HttpRequestValues values) {
      return call(values, () -> super.exchangeForBodilessEntity(values));
    }

    @Override
    public <T> ResponseEntity<T> exchangeForEntity(HttpRequestValues values, ParameterizedTypeReference<T> type) {
      return call(values, () -> super.exchangeForEntity(values, type));
    }

    private <T> T call(HttpRequestValues values, Supplier<T> send) {
      // The route and not the address: its values may name a person.
      String route = values.getHttpMethod() + " " + values.getUriTemplate();
      try {
        return send.get();
      } catch (RestClientResponseException error) {
        throw new ServiceCallException(service, error.getStatusCode().value() + " to " + route, error.getStatusCode().value(), error.getResponseBodyAsString(), error);
      } catch (RestClientException error) {
        throw new ServiceCallException(service, "no answer to " + route + " that can be read", null, null, error);
${listAudiences(clients).length > 0 ? `      } catch (OAuth2AuthorizationException error) {
        throw new ServiceCallException(service, "the issuer gave no token for it", null, null, error);
` : ''}      }
    }
  }
}
`;

const EXCHANGE_IMPORTS = [
  'org.springframework.security.core.Authentication',
  'org.springframework.security.oauth2.client.OAuth2AuthorizedClient',
  'org.springframework.security.oauth2.client.OAuth2AuthorizedClientService',
  'org.springframework.security.oauth2.client.TokenExchangeOAuth2AuthorizedClientProvider',
  'org.springframework.security.oauth2.client.endpoint.RestClientTokenExchangeTokenResponseClient',
  'org.springframework.security.oauth2.core.OAuth2AccessToken',
  'org.springframework.security.oauth2.jwt.Jwt',
  'org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken',
  'org.springframework.web.context.request.RequestAttributes',
  'org.springframework.web.context.request.RequestContextHolder',
];
const TOKEN_IMPORTS = [
  'java.util.List',
  'java.util.Map',
  'org.springframework.beans.factory.annotation.Value',
  'org.springframework.context.annotation.Bean',
  'org.springframework.context.annotation.Configuration',
  'org.springframework.http.converter.FormHttpMessageConverter',
  'org.springframework.security.oauth2.client.AuthorizedClientServiceOAuth2AuthorizedClientManager',
  'org.springframework.security.oauth2.client.ClientCredentialsOAuth2AuthorizedClientProvider',
  'org.springframework.security.oauth2.client.InMemoryOAuth2AuthorizedClientService',
  'org.springframework.security.oauth2.client.OAuth2AuthorizeRequest',
  'org.springframework.security.oauth2.client.OAuth2AuthorizedClientManager',
  'org.springframework.security.oauth2.client.endpoint.RestClientClientCredentialsTokenResponseClient',
  'org.springframework.security.oauth2.client.http.OAuth2ErrorResponseErrorHandler',
  'org.springframework.security.oauth2.client.registration.ClientRegistration',
  'org.springframework.security.oauth2.client.registration.InMemoryClientRegistrationRepository',
  'org.springframework.security.oauth2.client.web.client.support.OAuth2RestClientHttpServiceGroupConfigurer',
  'org.springframework.security.oauth2.core.AuthorizationGrantType',
  'org.springframework.security.oauth2.core.http.converter.OAuth2AccessTokenResponseHttpMessageConverter',
  'org.springframework.util.Assert',
  'org.springframework.util.MultiValueMap',
  'org.springframework.web.client.RestClient',
];

const TOKEN_EXCHANGE = `
  /** Trades the token of the caller for one that is good for the other service (RFC 8693). */
  private OAuth2AuthorizedClientManager buildCallerTokens(RestClient issuer) {
    RestClientTokenExchangeTokenResponseClient requests = new RestClientTokenExchangeTokenResponseClient();
    requests.setRestClient(issuer);
    requests.addParametersConverter(grant -> buildAudience(grant.getClientRegistration()));
    TokenExchangeOAuth2AuthorizedClientProvider provider = new TokenExchangeOAuth2AuthorizedClientProvider();
    provider.setAccessTokenResponseClient(requests);
    // As an access token, which is what it is: Spring names the type of its Jwt "jwt", which not every issuer takes here.
    provider.setSubjectTokenResolver(context -> {
      Jwt token = ((JwtAuthenticationToken) context.getPrincipal()).getToken();
      return new OAuth2AccessToken(OAuth2AccessToken.TokenType.BEARER, token.getTokenValue(), token.getIssuedAt(), token.getExpiresAt());
    });
    AuthorizedClientServiceOAuth2AuthorizedClientManager manager =
        new AuthorizedClientServiceOAuth2AuthorizedClientManager(new InMemoryClientRegistrationRepository(buildRegistrations(AuthorizationGrantType.TOKEN_EXCHANGE)), new RequestTokens());
    manager.setAuthorizedClientProvider(provider);
    return manager;
  }
`;

const REQUEST_TOKENS = `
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
`;

/** `isUserNamed`: some calls go on for the user; `hasOwnCalls`: others the service makes as itself. */
const renderTokens = (packageName: string, clientId: string, audiences: string[], isUserNamed: boolean, hasOwnCalls: boolean): string => `package ${packageName}.clients;

${[...TOKEN_IMPORTS, ...(isUserNamed ? EXCHANGE_IMPORTS : [])].sort().map((name) => `import ${name};`).join('\n')}

/**
 * The tokens this service shows to other services, each good for one of them only.${
   isUserNamed
     ? ` In a request with a token that one is exchanged:
 * the new one names the user and, in {@code act}, this service. Else the service shows a token of its own${hasOwnCalls ? ',\n * and always for the calls that name {@link #ITSELF}: only functions make them' : ''}.`
     : ` None of its calls goes on
 * for a user, so it shows a token of its own.`
 }
 */
@Configuration
class TokenConfiguration {
${isUserNamed && hasOwnCalls ? '  /** Before the name of the other service: this service calls as itself, whoever is waiting. */\n  static final String ITSELF = "itself:";\n\n' : ''}  /** The name of this service at the issuer. */
  private static final String CLIENT_ID = "${clientId}";
  private static final List<String> AUDIENCES = List.of(${audiences.map((name) => `"${name}"`).join(', ')});

  private final String tokenUrl;
  private final String secret;

  TokenConfiguration(@Value("\${AUTH_TOKEN_URL}") String tokenUrl, @Value("\${AUTH_CLIENT_SECRET}") String secret) {
    Assert.hasText(tokenUrl, "AUTH_TOKEN_URL is not set: this service needs it to get its tokens for other services");
    Assert.hasText(secret, "AUTH_CLIENT_SECRET is not set: this service needs it to get its tokens for other services");
    this.tokenUrl = tokenUrl;
    this.secret = secret;
  }

  @Bean
  OAuth2RestClientHttpServiceGroupConfigurer serviceTokens(RestClient.Builder client) {
    RestClient issuer = client
        .configureMessageConverters(converters -> converters.addCustomConverter(new FormHttpMessageConverter()).addCustomConverter(new OAuth2AccessTokenResponseHttpMessageConverter()))
        .defaultStatusHandler(new OAuth2ErrorResponseErrorHandler())
        .build();
    OAuth2AuthorizedClientManager own = buildOwnTokens(issuer);
${
  isUserNamed
    ? `    OAuth2AuthorizedClientManager ofCaller = buildCallerTokens(issuer);
    return OAuth2RestClientHttpServiceGroupConfigurer.from(request ->
        request.getPrincipal() instanceof JwtAuthenticationToken${hasOwnCalls ? ' && !request.getClientRegistrationId().startsWith(ITSELF)' : ''} ? ofCaller.authorize(request) : own.authorize(nameItself(request)));
`
    : `    return OAuth2RestClientHttpServiceGroupConfigurer.from(request -> own.authorize(nameItself(request)));
`
}  }

  /** Whoever the request comes from, the token is that of this service: one for all requests. */
  private static OAuth2AuthorizeRequest nameItself(OAuth2AuthorizeRequest request) {
    return OAuth2AuthorizeRequest.withClientRegistrationId(request.getClientRegistrationId()${isUserNamed && hasOwnCalls ? '.replace(ITSELF, "")' : ''}).principal(CLIENT_ID).build();
  }

  /** Kept until a minute before it expires. */
  private OAuth2AuthorizedClientManager buildOwnTokens(RestClient issuer) {
    RestClientClientCredentialsTokenResponseClient requests = new RestClientClientCredentialsTokenResponseClient();
    requests.setRestClient(issuer);
    requests.addParametersConverter(grant -> buildAudience(grant.getClientRegistration()));
    ClientCredentialsOAuth2AuthorizedClientProvider provider = new ClientCredentialsOAuth2AuthorizedClientProvider();
    provider.setAccessTokenResponseClient(requests);
    InMemoryClientRegistrationRepository registrations = new InMemoryClientRegistrationRepository(buildRegistrations(AuthorizationGrantType.CLIENT_CREDENTIALS));
    AuthorizedClientServiceOAuth2AuthorizedClientManager manager =
        new AuthorizedClientServiceOAuth2AuthorizedClientManager(registrations, new InMemoryOAuth2AuthorizedClientService(registrations));
    manager.setAuthorizedClientProvider(provider);
    return manager;
  }
${isUserNamed ? TOKEN_EXCHANGE : ''}
  /** One per service this one calls, under the name it has as an audience. */
  private List<ClientRegistration> buildRegistrations(AuthorizationGrantType grant) {
    return AUDIENCES.stream()
        .map(audience -> ClientRegistration.withRegistrationId(audience).authorizationGrantType(grant).tokenUri(tokenUrl).clientId(CLIENT_ID).clientSecret(secret).build())
        .toList();
  }

  private static MultiValueMap<String, String> buildAudience(ClientRegistration registration) {
    return MultiValueMap.fromSingleValue(Map.of("audience", registration.getRegistrationId()));
  }
${isUserNamed ? REQUEST_TOKENS : ''}}
`;

/** The files of the package `clients`, by name. */
export function serviceClientFiles(spec: Spec, clients: ServiceClient[], packageName: string, clientId: string, hasModels: boolean, isUserNamed: boolean): [string, string][] {
  const audiences = listAudiences(clients);
  const interfaces = clients.map((client): [string, string] => [`${client.className}.java`, renderClient(spec, client, packageName, hasModels, isUserNamed)]);
  const hasPathEnums = clients.some(({ calls }) => calls.called.some(({ id }) => listPathEnums(spec, spec.endpoints[id]!).length > 0));
  // Spring sends no record field by field. Matches a query, headers that are no Map, and a form; not a JSON body.
  const hasResolver = interfaces.some(([, source]) => /@ModelAttribute |@RequestHeader (?!Map<)|contentType = /.test(source));
  return [
    ...interfaces,
    ['ServiceCallException.java', renderException(packageName)],
    ['ServiceClientConfiguration.java', renderConfiguration(clients, packageName, hasResolver, hasPathEnums)],
    ...(hasResolver ? [['RecordArgumentResolver.java', renderResolver(packageName)] as [string, string]] : []),
    ...(audiences.length > 0 ? [['TokenConfiguration.java', renderTokens(packageName, clientId, audiences, isUserNamed, actsAlone(clients.map(({ calls }) => calls)))] as [string, string]] : []),
  ];
}
