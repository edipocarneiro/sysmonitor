package com.monitorplatform.core.web;

import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.blankOrNullString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.monitorplatform.core.config.SecurityConfig;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(ApiStatusController.class)
@Import(SecurityConfig.class)
class ApiStatusControllerTests {

    @Autowired
    private MockMvc mockMvc;

    @Test
    void publicStatusIsAvailableWithoutAuthentication() throws Exception {
        mockMvc.perform(get("/api/public/status"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.service").value("monitor-core"))
                .andExpect(jsonPath("$.status").value("UP"))
                .andExpect(jsonPath("$.timestamp", not(blankOrNullString())));
    }

    @Test
    void nonPublicApiRequiresAuthentication() throws Exception {
        mockMvc.perform(get("/api/private/status"))
                .andExpect(status().isUnauthorized());
    }
}
