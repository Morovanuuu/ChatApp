package backend.chat;

import org.springframework.context.annotation.Configuration;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;

/**
 * STOMP pe /ws. Clientul trimite la /app/conversatii/{id}/mesaje (ChatWebSocketController);
 * serverul impinge membrilor pe /user/queue/mesaje, /user/queue/conversatii si erorile pe /user/queue/erori.
 * Browserul nu poate pune header-e pe handshake, deci tokenul vine in cadrul CONNECT (StompAuthInterceptor).
 */
@Configuration
@EnableWebSocketMessageBroker
public class WebSocketConfig implements WebSocketMessageBrokerConfigurer {

    private final StompAuthInterceptor autentificare;

    public WebSocketConfig(StompAuthInterceptor autentificare) {
        this.autentificare = autentificare;
    }

    @Override
    public void registerStompEndpoints(StompEndpointRegistry registry) {
        // implicit doar aceeasi origine (echivalentul CORS); frontend-ul trece prin proxy-ul Vite
        registry.addEndpoint("/ws");
    }

    @Override
    public void configureMessageBroker(MessageBrokerRegistry registry) {
        registry.enableSimpleBroker("/queue");              // broker in memorie, doar cozi private
        registry.setApplicationDestinationPrefixes("/app"); // -> @MessageMapping
    }

    @Override
    public void configureClientInboundChannel(ChannelRegistration registration) {
        registration.interceptors(autentificare); // fiecare cadru venit de la browser
    }
}
