package backend.security;

import com.nimbusds.jose.jwk.source.ImmutableSecret;
import io.swagger.v3.oas.annotations.OpenAPIDefinition;
import io.swagger.v3.oas.annotations.enums.SecuritySchemeType;
import io.swagger.v3.oas.annotations.info.Info;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.security.SecurityScheme;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.factory.PasswordEncoderFactories;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.oauth2.server.resource.authentication.JwtGrantedAuthoritiesConverter;
import org.springframework.security.oauth2.server.resource.web.BearerTokenResolver;
import org.springframework.security.oauth2.server.resource.web.DefaultBearerTokenResolver;
import org.springframework.security.web.SecurityFilterChain;

import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;

@Configuration
// Butonul "Authorize" din Swagger UI: tokenul de la /api/auth/login se trimite ca Bearer la toate cererile
@OpenAPIDefinition(info = @Info(title = "ChatApp API", version = "1"),
        security = @SecurityRequirement(name = "bearer"))
@SecurityScheme(name = "bearer", type = SecuritySchemeType.HTTP, scheme = "bearer", bearerFormat = "JWT")
public class SecurityConfig {

    /** Frontend-ul React trimite tokenul in header, deci API-ul e stateless si nu are nevoie de CSRF. */
    @Bean
    public SecurityFilterChain apiSecurity(HttpSecurity http,
                                           JwtAuthenticationConverter jwtConverter,
                                           ProblemDetailSecurityHandler erori) throws Exception {
        http
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers(HttpMethod.POST, "/api/auth/login").permitAll()
                        .requestMatchers("/error").permitAll()
                        // handshake-ul WebSocket nu poate avea header Authorization; tokenul se verifica la STOMP CONNECT
                        .requestMatchers("/ws").permitAll()
                        // shortcut: Swagger e public (arata doar structura API-ului, nu date); in productie se dezactiveaza din springdoc.*.enabled
                        .requestMatchers("/swagger-ui.html", "/swagger-ui/**", "/v3/api-docs/**").permitAll()
                        .anyRequest().authenticated())
                .oauth2ResourceServer(rs -> rs
                        .bearerTokenResolver(tokenDinHeaderSauFluxSse())
                        .jwt(jwt -> jwt.jwtAuthenticationConverter(jwtConverter))
                        .authenticationEntryPoint(erori)  // 401
                        .accessDeniedHandler(erori))      // 403
                .exceptionHandling(ex -> ex
                        .authenticationEntryPoint(erori)
                        .accessDeniedHandler(erori))
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .csrf(csrf -> csrf.disable()); // fara cookie-uri, deci fara CSRF
        return http.build();
    }

    /**
     * Tokenul vine din header-ul Authorization; doar pentru fluxul SSE /api/prezenta si din ?access_token=,
     * pentru ca EventSource nu poate trimite header-e.
     */
    // shortcut: tokenul din URL poate ajunge in jurnalele proxy-urilor; in productie, un bilet scurt doar pentru flux
    private static BearerTokenResolver tokenDinHeaderSauFluxSse() {
        DefaultBearerTokenResolver header = new DefaultBearerTokenResolver();
        DefaultBearerTokenResolver headerSauUrl = new DefaultBearerTokenResolver();
        headerSauUrl.setAllowUriQueryParameter(true);
        return cerere -> ("/api/prezenta".equals(cerere.getRequestURI()) ? headerSauUrl : header).resolve(cerere);
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return PasswordEncoderFactories.createDelegatingPasswordEncoder(); // {bcrypt}...
    }

    @Bean
    public SecretKey jwtSecretKey(@Value("${app.jwt.secret}") String secret) {
        byte[] bytes = secret.getBytes(StandardCharsets.UTF_8);
        if (bytes.length < 32) {
            throw new IllegalStateException("app.jwt.secret: minim 32 de octeti");
        }
        return new SecretKeySpec(bytes, "HmacSHA256");
    }

    @Bean
    public JwtEncoder jwtEncoder(SecretKey key) { // semneaza
        return new NimbusJwtEncoder(new ImmutableSecret<>(key));
    }

    @Bean
    public JwtDecoder jwtDecoder(SecretKey key) { // verifica semnatura si "exp"
        return NimbusJwtDecoder.withSecretKey(key).macAlgorithm(MacAlgorithm.HS256).build();
    }

    /** Claim-ul "roles": ["ADMIN"] devine autoritatea ROLE_ADMIN. */
    @Bean
    public JwtAuthenticationConverter jwtAuthenticationConverter() {
        JwtGrantedAuthoritiesConverter roluri = new JwtGrantedAuthoritiesConverter();
        roluri.setAuthoritiesClaimName("roles");
        roluri.setAuthorityPrefix("ROLE_");
        JwtAuthenticationConverter converter = new JwtAuthenticationConverter();
        converter.setJwtGrantedAuthoritiesConverter(roluri);
        return converter;
    }
}
