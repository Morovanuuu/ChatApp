package backend.chat;

import org.junit.jupiter.api.Test;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.oauth2.jwt.BadJwtException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;

import java.security.Principal;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Test unitar, fara Spring si fara retea: cadre STOMP construite de mana. */
class StompAuthInterceptorTest {

    // "bun" e singurul token valid; restul sunt respinse ca de JwtDecoder-ul real
    private final StompAuthInterceptor interceptor = new StompAuthInterceptor(token -> {
        if (!token.equals("bun")) {
            throw new BadJwtException("semnatura invalida");
        }
        return Jwt.withTokenValue(token).header("alg", "HS256").subject("ana@chatapp.ro").build();
    }, new JwtAuthenticationConverter());

    private final MessageChannel canal = (mesaj, timeout) -> true;
    private final Principal ana = new UsernamePasswordAuthenticationToken("ana@chatapp.ro", null, List.of());

    private static Message<byte[]> cadru(StompCommand comanda, String destinatie, Principal utilizator,
                                         String authorization) {
        StompHeaderAccessor h = StompHeaderAccessor.create(comanda);
        if (destinatie != null) h.setDestination(destinatie);
        if (utilizator != null) h.setUser(utilizator);
        if (authorization != null) h.addNativeHeader("Authorization", authorization);
        h.setLeaveMutable(true); // ca interceptorul sa poata apela setUser la CONNECT
        return MessageBuilder.createMessage(new byte[0], h.getMessageHeaders());
    }

    @Test
    void connectCuTokenValidStabilesteUtilizatorul() {
        Message<?> m = interceptor.preSend(cadru(StompCommand.CONNECT, null, null, "Bearer bun"), canal);
        assertThat(StompHeaderAccessor.wrap(m).getUser().getName()).isEqualTo("ana@chatapp.ro");
    }

    @Test
    void connectFaraTokenSauCuTokenFalsEsteRefuzat() {
        assertThatThrownBy(() -> interceptor.preSend(cadru(StompCommand.CONNECT, null, null, null), canal))
                .isInstanceOf(BadCredentialsException.class);
        assertThatThrownBy(() -> interceptor.preSend(cadru(StompCommand.CONNECT, null, null, "Bearer fals"), canal))
                .isInstanceOf(BadCredentialsException.class);
        assertThatThrownBy(() -> interceptor.preSend(cadru(StompCommand.CONNECT, null, null, "bun"), canal))
                .isInstanceOf(BadCredentialsException.class);
    }

    @Test
    void abonareDoarLaCozilePrivate() {
        assertThatCode(() -> interceptor.preSend(cadru(StompCommand.SUBSCRIBE, "/user/queue/mesaje", ana, null), canal))
                .doesNotThrowAnyException();
        // direct in broker: ar putea ghici coada altei sesiuni
        assertThatThrownBy(() -> interceptor.preSend(cadru(StompCommand.SUBSCRIBE, "/queue/mesaje-user1", ana, null), canal))
                .isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> interceptor.preSend(cadru(StompCommand.SUBSCRIBE, "/user/queue/mesaje", null, null), canal))
                .isInstanceOf(AccessDeniedException.class);
    }

    @Test
    void trimitereDoarCatreAplicatie() {
        assertThatCode(() -> interceptor.preSend(cadru(StompCommand.SEND, "/app/conversatii/1/mesaje", ana, null), canal))
                .doesNotThrowAnyException();
        // un mesaj fals pus direct in coada lui Mihai
        assertThatThrownBy(() -> interceptor.preSend(cadru(StompCommand.SEND, "/user/mihai@chatapp.ro/queue/mesaje", ana, null), canal))
                .isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> interceptor.preSend(cadru(StompCommand.SEND, "/app/conversatii/1/mesaje", null, null), canal))
                .isInstanceOf(AccessDeniedException.class);
    }
}
