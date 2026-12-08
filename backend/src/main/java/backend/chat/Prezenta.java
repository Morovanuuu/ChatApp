package backend.chat;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.context.event.EventListener;
import org.springframework.http.MediaType;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter.SseEventBuilder;
import org.springframework.web.socket.messaging.SessionConnectedEvent;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;

import java.io.IOException;
import java.security.Principal;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Supplier;

/**
 * Cine e online, prin Server-Sent Events: GET /api/prezenta (text/event-stream), doar server -> browser.
 * Online = are cel putin o conexiune STOMP deschisa (un utilizator poate avea mai multe tab-uri).
 * <pre>
 * event: LISTA       id: 1733-0   data: ["ana@chatapp.ro"]      la conectare: cine e online acum
 * event: CONECTAT    id: 1733-1   data: {"email":"mihai@..."}
 * event: DECONECTAT  id: 1733-2   data: {"email":"mihai@..."}
 * </pre>
 * La reconectare, browserul trimite Last-Event-ID si primeste doar ce a pierdut (din ultimele 50).
 */
@RestController
@Tag(name = "Prezenta", description = "Flux SSE cu utilizatorii conectati")
public class Prezenta {

    public enum Tip { CONECTAT, DECONECTAT }

    public record Schimbare(String email) { }

    private record Inregistrare(long nr, Tip tip, String email) { }

    // id-urile incep cu momentul pornirii: dupa o repornire, un Last-Event-ID vechi nu se confunda cu unul nou
    private final String pornire = Long.toString(System.currentTimeMillis());
    private final Map<String, String> sesiuni = new HashMap<>(); // id sesiune STOMP -> email
    private final Deque<Inregistrare> istoric = new ArrayDeque<>();
    private final List<SseEmitter> abonati = new CopyOnWriteArrayList<>();
    private long ultimulNr = 0;

    @GetMapping(path = "/api/prezenta", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    @Operation(summary = "Flux SSE: cine e online",
            description = "EventSource nu poate trimite header-e, deci tokenul vine ca ?access_token=...")
    public synchronized SseEmitter aboneaza(@RequestHeader(name = "Last-Event-ID", required = false) String ultimulId)
            throws IOException {
        SseEmitter emitter = new SseEmitter(Duration.ofMinutes(30).toMillis());
        emitter.onCompletion(() -> abonati.remove(emitter));
        emitter.onTimeout(emitter::complete); // browserul se reconecteaza singur, cu Last-Event-ID
        emitter.onError(e -> abonati.remove(emitter));

        emitter.send(SseEmitter.event().reconnectTime(3000).comment("conectat"));
        Long ratat = nrDinId(ultimulId);
        if (ratat != null && ratat >= primulNr() - 1) {
            for (Inregistrare r : istoric) {
                if (r.nr() > ratat) emitter.send(cadru(r));
            }
        } else {
            // prima conectare, sau a lipsit prea mult: starea completa
            emitter.send(SseEmitter.event().id(pornire + "-" + ultimulNr).name("LISTA")
                    .data(new TreeSet<>(sesiuni.values()), MediaType.APPLICATION_JSON));
        }
        abonati.add(emitter);
        return emitter;
    }

    @EventListener
    public synchronized void laConectare(SessionConnectedEvent e) {
        Principal u = e.getUser();
        if (u == null) return;
        boolean eraOnline = sesiuni.containsValue(u.getName());
        sesiuni.put(SimpMessageHeaderAccessor.getSessionId(e.getMessage().getHeaders()), u.getName());
        if (!eraOnline) anunta(Tip.CONECTAT, u.getName());
    }

    /** Spring poate trimite acest eveniment de doua ori pentru aceeasi sesiune; remove o ignora pe a doua. */
    @EventListener
    public synchronized void laDeconectare(SessionDisconnectEvent e) {
        String email = sesiuni.remove(e.getSessionId());
        if (email != null && !sesiuni.containsValue(email)) anunta(Tip.DECONECTAT, email);
    }

    @Scheduled(fixedRate = 25_000) // tine fluxul deschis prin proxy-uri si descopera clientii plecati
    public void puls() {
        trimiteTuturor(() -> SseEmitter.event().comment("puls"));
    }

    private void anunta(Tip tip, String email) {
        Inregistrare r = new Inregistrare(++ultimulNr, tip, email);
        istoric.addLast(r);
        if (istoric.size() > 50) istoric.removeFirst();
        trimiteTuturor(() -> cadru(r));
    }

    private SseEventBuilder cadru(Inregistrare r) {
        return SseEmitter.event()
                .id(pornire + "-" + r.nr())                                // id: 1733-7
                .name(r.tip().name())                                      // event: CONECTAT
                .data(new Schimbare(r.email()), MediaType.APPLICATION_JSON); // data: {"email":...}
    }

    private void trimiteTuturor(Supplier<SseEventBuilder> cadru) {
        for (SseEmitter emitter : abonati) {
            try {
                emitter.send(cadru.get()); // un cadru nou pentru fiecare client
            } catch (IOException | IllegalStateException ex) {
                abonati.remove(emitter); // clientul a inchis pagina
            }
        }
    }

    private long primulNr() {
        return istoric.isEmpty() ? ultimulNr + 1 : istoric.getFirst().nr();
    }

    /** null daca id-ul lipseste, e de la alta pornire a serverului sau e din viitor. */
    private Long nrDinId(String id) {
        if (id == null || !id.startsWith(pornire + "-")) return null;
        try {
            long nr = Long.parseLong(id.substring(pornire.length() + 1));
            return nr <= ultimulNr ? nr : null;
        } catch (NumberFormatException e) {
            return null;
        }
    }
}
