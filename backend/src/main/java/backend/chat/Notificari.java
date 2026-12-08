package backend.chat;

import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionalEventListener;

import java.util.List;

/** Impinge pe WebSocket ce publica ChatService, abia dupa commit: nu anuntam date care pot face rollback. */
@Component
public class Notificari {

    /** coada e relativa la /user, de ex. "/queue/mesaje"; destinatarii sunt emailuri. */
    public record Notificare(List<String> destinatari, String coada, Object continut) { }

    private final SimpMessagingTemplate ws;

    public Notificari(SimpMessagingTemplate ws) {
        this.ws = ws;
    }

    @TransactionalEventListener
    public void trimite(Notificare n) {
        n.destinatari().forEach(email -> ws.convertAndSendToUser(email, n.coada(), n.continut()));
    }
}
