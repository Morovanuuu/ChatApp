package backend.chat;

import backend.security.TokenService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.messaging.converter.StringMessageConverter;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.messaging.simp.stomp.StompFrameHandler;
import org.springframework.messaging.simp.stomp.StompHeaders;
import org.springframework.messaging.simp.stomp.StompSession;
import org.springframework.messaging.simp.stomp.StompSessionHandlerAdapter;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.util.MimeTypeUtils;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;

import java.lang.reflect.Type;
import java.util.List;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeoutException;

import static java.util.concurrent.TimeUnit.MILLISECONDS;
import static java.util.concurrent.TimeUnit.SECONDS;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Server real pe port aleator; nu scrie nimic in baza de date. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class WebSocketTest {

    @LocalServerPort
    int port;

    @Autowired
    TokenService tokenuri;

    @Autowired
    SimpMessagingTemplate ws;

    private StompSession conecteaza(String token) throws Exception {
        WebSocketStompClient client = new WebSocketStompClient(new StandardWebSocketClient());
        client.setMessageConverter(new StringMessageConverter() {{
            addSupportedMimeTypes(MimeTypeUtils.APPLICATION_JSON); // serverul trimite JSON; il citim ca text
        }});
        StompHeaders connect = new StompHeaders();
        if (token != null) {
            connect.add("Authorization", "Bearer " + token);
        }
        return client.connectAsync("ws://localhost:" + port + "/ws", new WebSocketHttpHeaders(), connect,
                new StompSessionHandlerAdapter() { }).get(5, SECONDS);
    }

    private StompSession conecteazaCa(String email) throws Exception {
        return conecteaza(tokenuri.genereaza(new UsernamePasswordAuthenticationToken(email, null, List.of())));
    }

    private BlockingQueue<String> aboneaza(String email) throws Exception {
        return aboneaza(conecteazaCa(email), email, "/queue/mesaje");
    }

    /**
     * Se aboneaza la /user + coada. Simple broker-ul nu confirma abonarea (RECEIPT),
     * asa ca trimitem "ping" pana ajunge unul: abia atunci stim ca mesajele de dupa nu se pierd.
     */
    private BlockingQueue<String> aboneaza(StompSession sesiune, String email, String coada) throws Exception {
        BlockingQueue<String> primite = new LinkedBlockingQueue<>();
        CountDownLatch activ = new CountDownLatch(1);
        sesiune.subscribe("/user" + coada, new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return String.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                if ("ping".equals(payload)) {
                    activ.countDown();
                } else {
                    primite.add((String) payload);
                }
            }
        });
        for (int i = 0; i < 50 && activ.getCount() > 0; i++) {
            ws.convertAndSendToUser(email, coada, "ping");
            activ.await(100, MILLISECONDS);
        }
        assertThat(activ.getCount()).as("abonarea lui " + email + " a devenit activa").isZero();
        return primite;
    }

    private static void trimiteJson(StompSession sesiune, String destinatie, String json) {
        StompHeaders h = new StompHeaders();
        h.setDestination(destinatie);
        h.setContentType(MimeTypeUtils.APPLICATION_JSON);
        sesiune.send(h, json);
    }

    @Test
    void faraTokenSauCuTokenFalsConexiuneaEsteRefuzata() {
        // serverul raspunde cu ERROR si inchide conexiunea, deci nu asteptam pana la timeout
        assertThatThrownBy(() -> conecteaza(null)).isNotInstanceOf(TimeoutException.class);
        assertThatThrownBy(() -> conecteaza("nu.e.jwt")).isNotInstanceOf(TimeoutException.class);
    }

    @Test
    void fiecarePrimesteDoarCeEAlLui() throws Exception {
        BlockingQueue<String> ana = aboneaza("ana@chatapp.ro");
        BlockingQueue<String> mihai = aboneaza("mihai@chatapp.ro");

        ws.convertAndSendToUser("mihai@chatapp.ro", "/queue/mesaje", Map.of("continut", "pentru Mihai"));

        assertThat(mihai.poll(5, SECONDS)).isEqualTo("{\"continut\":\"pentru Mihai\"}");
        assertThat(ana.poll(1, SECONDS)).isNull();
    }

    @Test
    void clientulNuPoateTrimiteMesajeFalse() throws Exception {
        BlockingQueue<String> mihai = aboneaza("mihai@chatapp.ro");
        StompSession ana = conecteazaCa("ana@chatapp.ro");

        ana.send("/user/mihai@chatapp.ro/queue/mesaje", "{\"continut\":\"fals\"}");

        assertThat(mihai.poll(1, SECONDS)).isNull();
    }

    @Test
    void eroareaLaTrimitereAjungeDoarLaExpeditor() throws Exception {
        StompSession ana = conecteazaCa("ana@chatapp.ro");
        BlockingQueue<String> erori = aboneaza(ana, "ana@chatapp.ro", "/queue/erori");

        // ana nu e membra (conversatia nu exista): acelasi raspuns ca 404 la REST
        trimiteJson(ana, "/app/conversatii/999999/mesaje", "{\"continut\":\"Salut\"}");
        assertThat(erori.poll(5, SECONDS)).isEqualTo("{\"mesaj\":\"Conversatia nu exista\"}");

        // validarea @Valid din MesajNou, ca la REST
        trimiteJson(ana, "/app/conversatii/999999/mesaje", "{\"continut\":\"   \"}");
        assertThat(erori.poll(5, SECONDS)).contains("Date invalide");
    }
}
