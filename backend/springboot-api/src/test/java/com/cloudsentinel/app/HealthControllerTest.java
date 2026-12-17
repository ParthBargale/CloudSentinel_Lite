package com.cloudsentinel.app;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest(properties = {"cloudsentinel.chaos.enabled=true", "cloudsentinel.chaos.token=secret"})
@AutoConfigureMockMvc
class HealthControllerTest {
    @Autowired MockMvc mvc;
    @Autowired ChaosState state;

    @Test
    void healthyByDefault() throws Exception {
        state.setFailing(false);
        mvc.perform(get("/health")).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("UP"));
    }

    @Test
    void failReturns503ThenRecovers() throws Exception {
        mvc.perform(post("/api/chaos/fail").header("X-Chaos-Token", "secret")).andExpect(status().isOk());
        mvc.perform(get("/health")).andExpect(status().isServiceUnavailable()).andExpect(jsonPath("$.status").value("DOWN"));
        mvc.perform(post("/api/chaos/recover").header("X-Chaos-Token", "secret")).andExpect(status().isOk());
        mvc.perform(get("/health")).andExpect(status().isOk());
    }

    @Test
    void chaosRejectsWrongToken() throws Exception {
        mvc.perform(post("/api/chaos/fail").header("X-Chaos-Token", "nope")).andExpect(status().isForbidden());
    }
}
