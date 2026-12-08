package backend.chat;

import backend.chat.ChatController.MesajNou;
import jakarta.validation.Valid;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.messaging.handler.annotation.DestinationVariable;
import org.springframework.messaging.handler.annotation.MessageExceptionHandler;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.messaging.handler.annotation.support.MethodArgumentNotValidException;
import org.springframework.messaging.simp.annotation.SendToUser;
import org.springframework.stereotype.Controller;
import org.springframework.web.server.ResponseStatusException;

import java.security.Principal;

/**
 * Trimiterea mesajelor prin STOMP; echivalentul lui POST /api/conversatii/{id}/mesaje.
 * Nu intoarce nimic: mesajul salvat ajunge la toti membrii prin Notificari, dupa commit.
 */
@Controller
public class ChatWebSocketController {

    public record Eroare(String mesaj) { }

    private static final Logger log = LoggerFactory.getLogger(ChatWebSocketController.class);

    private final ChatService chat;

    public ChatWebSocketController(ChatService chat) {
        this.chat = chat;
    }

    @MessageMapping("/conversatii/{id}/mesaje") // clientul trimite la /app/conversatii/{id}/mesaje
    public void trimite(@DestinationVariable Long id, @Payload @Valid MesajNou mesaj, Principal autor) {
        // autorul vine din tokenul verificat la CONNECT, nu din mesaj, deci nu poate fi falsificat
        chat.trimite(autor.getName(), id, mesaj.continut());
    }

    /** Echivalentul @ExceptionHandler: eroarea ajunge doar la sesiunea care a trimis mesajul. */
    @MessageExceptionHandler
    @SendToUser(destinations = "/queue/erori", broadcast = false)
    public Eroare eroare(Exception e) {
        if (e instanceof ResponseStatusException r) {
            return new Eroare(r.getReason()); // aceleasi texte ca la REST, de ex. "Conversatia nu exista"
        }
        if (e instanceof MethodArgumentNotValidException) {
            return new Eroare("Date invalide. Verifică ce ai completat.");
        }
        log.error("Eroare la trimiterea prin STOMP", e);
        return new Eroare("Mesajul nu a putut fi trimis.");
    }
}
