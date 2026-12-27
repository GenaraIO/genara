import { buildPathSegments } from '@genara-io/plugin-sdk';
import { formatStringLiteral } from './java';
import type { Spec } from './render';
import type { RouteAccess } from './route-access.js';

type Rule = { method: string; path: string; variables: number; length: number; access: RouteAccess };

const buildRule = (method: string, path: string, access: RouteAccess): Rule => {
  const segments = buildPathSegments(path);
  return {
    method,
    path: `/${segments.map((segment) => ('param' in segment ? `{${segment.param}}` : segment.text)).join('/')}`,
    variables: segments.filter((segment) => 'param' in segment).length,
    length: segments.reduce((sum, segment) => sum + 1 + ('param' in segment ? 1 : segment.text.length), 0),
    access,
  };
};

/** Spring MVC's own order (PathPattern.SPECIFICITY_COMPARATOR): the first rule that matches a request is that of the handler it reaches. */
const compareRules = (left: Rule, right: Rule): number =>
  left.variables - right.variables || right.length - left.length || left.path.localeCompare(right.path) || left.method.localeCompare(right.method);

function writeAccess(access: RouteAccess): string {
  if (access.kind === 'public') return 'permitAll()';
  if (access.kind === 'signedIn') return 'authenticated()';
  if (access.kind === 'closed') return 'denyAll()';
  const authorities = [...access.roles.map((role) => `ROLE_${role}`), ...access.services.map((service) => `SERVICE_${service}`)];
  return `hasAnyAuthority(${authorities.map(formatStringLiteral).join(', ')})`;
}

/** The dependency a service that checks its callers adds to its pom. */
export const SECURITY_STARTER = `    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-security-oauth2-resource-server</artifactId>
    </dependency>
`;

/** `security/SecurityConfiguration.java`: who may call each route, and how a token names its caller. */
export function renderSecurityConfiguration(spec: Spec, routes: ReadonlyMap<string, RouteAccess>, packageName: string): string {
  const rules = [...routes].map(([id, access]) => buildRule(spec.endpoints[id]!.method, spec.endpoints[id]!.path, access)).sort(compareRules);
  return `package ${packageName}.security;

import jakarta.servlet.DispatcherType;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletRequest;
import jakarta.servlet.ServletResponse;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.authentication.AuthenticationServiceException;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtTypeValidator;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.oauth2.server.resource.web.authentication.BearerTokenAuthenticationFilter;
import org.springframework.security.web.SecurityFilterChain;

/**
 * Who may call a route: first the token of the caller is checked, then its roles or its service. A route without a rule
 * here is refused, so a new handler needs a line of its own. A handler reads the token with
 * {@code @AuthenticationPrincipal Jwt}.
 */
@Configuration
public class SecurityConfiguration {

  @Bean
  SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
    return http
        .authorizeHttpRequests(routes -> routes
            // The answer of a request that failed; its route was checked before.
            .dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
${rules.map((rule) => `            .requestMatchers(HttpMethod.${rule.method}, ${formatStringLiteral(rule.path)}).${writeAccess(rule.access)}\n`).join('')}            .anyRequest().denyAll())
        .oauth2ResourceServer(server -> server.jwt(Customizer.withDefaults()))
        .addFilterBefore(SecurityConfiguration::answerOutage, BearerTokenAuthenticationFilter.class)
        // No session and no cookie: nothing a foreign page could send along.
        .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
        .csrf(AbstractHttpConfigurer::disable)
        .build();
  }

  /** An issuer that does not answer is no fault of the caller: 503, neither 401 nor 500. */
  private static void answerOutage(ServletRequest request, ServletResponse response, FilterChain chain) throws IOException, ServletException {
    try {
      chain.doFilter(request, response);
    } catch (AuthenticationServiceException outage) {
      LoggerFactory.getLogger(SecurityConfiguration.class).error("A token cannot be checked: {}", outage.getMessage());
      ((HttpServletResponse) response).sendError(HttpServletResponse.SC_SERVICE_UNAVAILABLE);
    }
  }

  /** Runs beside the checks of the signature, the issuer, the audience and the times. */
  @Bean
  OAuth2TokenValidator<Jwt> callerValidator() {
    return token -> {
      boolean isNamed = token.getSubject() != null && !token.getSubject().isEmpty();
      boolean isActorNamed = token.getClaims().get("act") == null || readActor(token) != null;
      return token.getExpiresAt() != null && isNamed && isActorNamed
          ? OAuth2TokenValidatorResult.success()
          : OAuth2TokenValidatorResult.failure(new OAuth2Error("invalid_token", "The token needs exp, sub and the name of its actor", null));
    };
  }

  /** Takes the place of Spring's own check of the type, which refuses at+jwt, the type of an access token in RFC 9068. */
  @Bean
  JwtTypeValidator typeValidator() {
    JwtTypeValidator validator = new JwtTypeValidator("JWT", "at+jwt");
    validator.setAllowEmpty(true);
    return validator;
  }

  /** ROLE_ for each role of a user, SERVICE_ for the service that calls. */
  @Bean
  JwtAuthenticationConverter jwtAuthenticationConverter() {
    JwtAuthenticationConverter converter = new JwtAuthenticationConverter();
    converter.setJwtGrantedAuthoritiesConverter(token -> {
      List<GrantedAuthority> authorities = new ArrayList<>();
      if (token.getClaims().get("act") != null) {
        // A service that calls for a user has no more rights than its own: the roles are those of the user.
        authorities.add(new SimpleGrantedAuthority("SERVICE_" + readActor(token)));
        return authorities;
      }
      if (token.getClaims().get("roles") instanceof List<?> roles) {
        for (Object role : roles) {
          if (role instanceof String name) authorities.add(new SimpleGrantedAuthority("ROLE_" + name));
        }
      }
      // The token of a user names the app it signed in with as client_id too: only a service is its own subject (RFC 9068, 2.2).
      if (token.getSubject().equals(token.getClaims().get("client_id"))) authorities.add(new SimpleGrantedAuthority("SERVICE_" + token.getSubject()));
      return authorities;
    });
    return converter;
  }

  /** The service that calls for the subject. Only the outermost actor counts, those inside it are history (RFC 8693, 4.1). */
  private static String readActor(Jwt token) {
    if (!(token.getClaims().get("act") instanceof Map<?, ?> actor)) return null;
    if (actor.get("client_id") instanceof String client && !client.isEmpty()) return client;
    return actor.get("sub") instanceof String subject && !subject.isEmpty() ? subject : null;
  }
}
`;
}

/** `security/IssuerClientConfiguration.java`: how the service loads the keys of the issuer. */
export const renderIssuerClient = (packageName: string): string => `package ${packageName}.security;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.http.HttpClient;
import java.time.Duration;
import org.springframework.boot.security.oauth2.server.resource.autoconfigure.JwkSetUriJwtDecoderBuilderCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpRequest;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.client.ClientHttpRequestExecution;
import org.springframework.http.client.ClientHttpRequestInterceptor;
import org.springframework.http.client.ClientHttpResponse;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.client.RestTemplate;

/** Loads the keys of the issuer. */
@Configuration
class IssuerClientConfiguration {
  private static final Duration TIMEOUT = Duration.ofSeconds(10);

  @Bean
  JwkSetUriJwtDecoderBuilderCustomizer issuerClient() {
    // Over plain HTTP the client would ask to change to HTTP/2 first, which not every server takes.
    HttpClient client = HttpClient.newBuilder().connectTimeout(TIMEOUT).version(HttpClient.Version.HTTP_1_1).build();
    JdkClientHttpRequestFactory requests = new JdkClientHttpRequestFactory(client);
    requests.setReadTimeout(TIMEOUT);
    RestTemplate issuer = new RestTemplate(requests);
    issuer.getInterceptors().add(new LoadLimit());
    return decoder -> decoder.restOperations(issuer);
  }

  /** Spring loads the keys again for every token with an unknown one. Too soon after the last time it gets the last answer again. */
  private static final class LoadLimit implements ClientHttpRequestInterceptor {
    private static final Duration AFTER_KEYS = Duration.ofSeconds(30);
    private static final Duration AFTER_FAILURE = Duration.ofSeconds(1);

    private Answer keys;
    private IOException failure;
    private long loadedAt;

    @Override
    public synchronized ClientHttpResponse intercept(HttpRequest request, byte[] body, ClientHttpRequestExecution execution) throws IOException {
      Duration age = Duration.ofNanos(System.nanoTime() - loadedAt);
      if (failure != null && age.compareTo(AFTER_FAILURE) < 0) throw new IOException(failure.getMessage(), failure);
      if (failure == null && keys != null && age.compareTo(AFTER_KEYS) < 0) return keys;
      try (ClientHttpResponse response = execution.execute(request, body)) {
        if (!response.getStatusCode().is2xxSuccessful()) throw new IOException("the issuer answered " + response.getStatusCode());
        keys = new Answer(response.getStatusCode(), response.getHeaders(), response.getBody().readAllBytes());
        failure = null;
        return keys;
      } catch (IOException error) {
        failure = error;
        throw error;
      } finally {
        loadedAt = System.nanoTime();
      }
    }
  }

  /** An answer that can be read more than once. */
  private record Answer(HttpStatusCode status, HttpHeaders headers, byte[] content) implements ClientHttpResponse {
    @Override
    public HttpStatusCode getStatusCode() {
      return status;
    }

    @Override
    public String getStatusText() {
      return "";
    }

    @Override
    public HttpHeaders getHeaders() {
      return headers;
    }

    @Override
    public InputStream getBody() {
      return new ByteArrayInputStream(content);
    }

    @Override
    public void close() {
      // Nothing to close: the content is in memory.
    }
  }
}
`;
