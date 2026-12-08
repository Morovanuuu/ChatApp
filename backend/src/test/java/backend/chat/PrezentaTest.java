package backend.chat;

import backend.security.TokenService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.messaging.simp.stomp.StompHeaders;
import org.springframework.messaging.simp.stomp.StompSession;
import org.springframework.messaging.simp.stomp.StompSessionHandlerAdapter;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpResponse.BodyHandlers;
import java.util.*;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.stream.Stream;

import static java.util.concurrent.TimeUnit.SECONDS;
import static org.assertj.core.api.Assertions.assertThat;

/** Fluxul SSE citit ca de un browser: cererea ramane deschisa, liniile id:/event:/data: formeaza evenimente. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class PrezentaTest {

    // nu ana/mihai: WebSocketTest lasa sesiunile lor deschise in acelasi context
    private static final String EMAIL = "prezenta@chatapp.ro";

    @LocalServerPort
    int port;

    @Autowired
    TokenService tokenuri;

    private final HttpClient http = HttpClient.newHttpClient();
    private final List<HttpResponse<Stream<String>>> deschise = new ArrayList<>();

    @AfterEach
    void inchide() {
        deschise.forEach(r -> r.body().close());
    }

    private String token() {
        return tokenuri.genereaza(new UsernamePasswordAuthenticationToken(EMAIL, null, List.of()));
    }

    private HttpResponse<Stream<String>> cerere(String cale, String ultimulId) throws Exception {
        HttpRequest.Builder c = HttpRequest.newBuilder(URI.create("http://localhost:" + port + cale))
                .header("Accept", "text/event-stream");
        if (ultimulId != null) c.header("Last-Event-ID", ultimulId);
        HttpResponse<Stream<String>> r = http.send(c.build(), BodyHandlers.ofLines());
        deschise.add(r);
        return r;
    }

    /** Evenimentele cu nume, in ordinea sosirii; comentariile (":puls") si "retry:" se ignora. */
    private BlockingQueue<Map<String, String>> deschideFlux(String ultimulId) throws Exception {
        HttpResponse<Stream<String>> r = cerere("/api/prezenta?access_token=" + token(), ultimulId);
        assertThat(r.statusCode()).isEqualTo(200);
        BlockingQueue<Map<String, String>> evenimente = new LinkedBlockingQueue<>();
        Thread.ofVirtual().start(() -> {
            Map<String, String> curent = new HashMap<>();
            try {
                r.body().forEach(linie -> {
                    if (linie.isEmpty()) { // linia goala incheie un eveniment
                        if (curent.containsKey("event")) evenimente.add(Map.copyOf(curent));
                        curent.clear();
                    } else if (!linie.startsWith(":")) {
                        int i = linie.indexOf(':');
                        curent.put(linie.substring(0, i), linie.substring(i + 1).stripLeading());
                    }
                });
            } catch (RuntimeException inchis) {
                // fluxul a fost inchis de test
            }
        });
        return evenimente;
    }

    private StompSession conecteazaStomp() throws Exception {
        StompHeaders connect = new StompHeaders();
        connect.add("Authorization", "Bearer " + token());
        return new WebSocketStompClient(new StandardWebSocketClient())
                .connectAsync("ws://localhost:" + port + "/ws", new WebSocketHttpHeaders(), connect,
                        new StompSessionHandlerAdapter() { }).get(5, SECONDS);
    }

    /** Urmatorul eveniment despre EMAIL; ignora ce fac alte teste in acelasi timp. */
    private static Map<String, String> urmatorul(BlockingQueue<Map<String, String>> flux) throws Exception {
        for (Map<String, String> e; (e = flux.poll(5, SECONDS)) != null; ) {
            if (e.get("data").contains(EMAIL)) return e;
        }
        return null;
    }

    @Test
    void faraTokenSauCuTokenInUrlPeAltaCale401() throws Exception {
        assertThat(cerere("/api/prezenta", null).statusCode()).isEqualTo(401);
        // tokenul din URL e acceptat doar pentru fluxul SSE
        assertThat(cerere("/api/conversatii?access_token=" + token(), null).statusCode()).isEqualTo(401);
    }

    @Test
    void anuntaConectareaSiDeconectarea() throws Exception {
        BlockingQueue<Map<String, String>> flux = deschideFlux(null);
        Map<String, String> lista = flux.poll(5, SECONDS);
        assertThat(lista).containsEntry("event", "LISTA");
        assertThat(lista.get("data")).doesNotContain(EMAIL);

        StompSession stomp = conecteazaStomp();
        Map<String, String> conectat = urmatorul(flux);
        assertThat(conectat).containsEntry("event", "CONECTAT").containsKey("id");
        assertThat(conectat.get("data")).isEqualTo("{\"email\":\"" + EMAIL + "\"}");

        stomp.disconnect();
        assertThat(urmatorul(flux)).containsEntry("event", "DECONECTAT");
    }

    @Test
    void laReconectareCuLastEventIdPrimesteDoarCeAPierdut() throws Exception {
        BlockingQueue<Map<String, String>> flux = deschideFlux(null);
        String ultimulVazut = flux.poll(5, SECONDS).get("id"); // id-ul din LISTA
        deschise.getFirst().body().close(); // clientul "pierde conexiunea"

        StompSession stomp = conecteazaStomp(); // intre timp, utilizatorul intra
        BlockingQueue<Map<String, String>> reluat = deschideFlux(ultimulVazut);
        Map<String, String> primul = reluat.poll(5, SECONDS);
        assertThat(primul.get("event")).as("fara LISTA, doar ce s-a pierdut").isNotEqualTo("LISTA");
        Map<String, String> conectat = primul.get("data").contains(EMAIL) ? primul : urmatorul(reluat);
        assertThat(conectat).containsEntry("event", "CONECTAT");

        stomp.disconnect();
        assertThat(urmatorul(reluat)).containsEntry("event", "DECONECTAT");
    }
}
