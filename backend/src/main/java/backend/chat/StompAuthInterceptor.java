package backend.chat;

import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.stereotype.Component;

/**
 * Verifica fiecare cadru STOMP venit de la browser (filtrele HTTP vad doar handshake-ul catre /ws).
 * O exceptie aruncata aici ajunge la client ca un cadru ERROR, iar conexiunea se inchide.
 */
@Component
public class StompAuthInterceptor implements ChannelInterceptor {

    // aceleasi beanuri ca pentru API-ul REST
    private final JwtDecoder jwtDecoder;
    private final JwtAuthenticationConverter jwtConverter;

    public StompAuthInterceptor(JwtDecoder jwtDecoder, JwtAuthenticationConverter jwtConverter) {
        this.jwtDecoder = jwtDecoder;
        this.jwtConverter = jwtConverter;
    }

    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        StompHeaderAccessor cadru = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
        if (cadru == null || cadru.getCommand() == null) {
            return message; // heartbeat
        }
        switch (cadru.getCommand()) {
            case CONNECT -> autentifica(cadru);
            case SUBSCRIBE -> verificaDestinatia(cadru, "/user/queue/");
            case SEND -> verificaDestinatia(cadru, "/app/");
            default -> { }
        }
        return message;
    }

    /** Fara canale publice in ChatApp: conexiunea cere token. */
    private void autentifica(StompHeaderAccessor cadru) {
        String header = cadru.getFirstNativeHeader("Authorization");
        if (header == null || !header.startsWith("Bearer ")) {
            throw new BadCredentialsException("Se asteapta: Bearer <token>");
        }
        try {
            // semnatura + expirare; numele utilizatorului devine emailul (subject), pentru toata conexiunea
            cadru.setUser(jwtConverter.convert(jwtDecoder.decode(header.substring(7))));
        } catch (JwtException e) {
            throw new BadCredentialsException("Token invalid sau expirat", e);
        }
    }

    /**
     * SUBSCRIBE doar la /user/queue/... (ajunge numai la sesiunile utilizatorului logat), SEND doar la /app/...
     * (metodele @MessageMapping). Altfel un client ar putea asculta sau falsifica mesajele altora direct prin broker.
     */
    private static void verificaDestinatia(StompHeaderAccessor cadru, String prefixPermis) {
        if (cadru.getUser() == null) {
            throw new AccessDeniedException("Lipseste autentificarea (CONNECT)");
        }
        String destinatie = cadru.getDestination();
        if (destinatie == null || !destinatie.startsWith(prefixPermis)) {
            throw new AccessDeniedException("Destinatie nepermisa pentru " + cadru.getCommand() + ": " + destinatie);
        }
    }
}
