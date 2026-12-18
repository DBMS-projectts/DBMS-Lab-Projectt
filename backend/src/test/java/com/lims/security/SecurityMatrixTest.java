package com.lims.security;

import com.lims.config.SecurityConfig;
import com.lims.controller.AiController;
import com.lims.controller.BookController;
import com.lims.controller.BorrowingController;
import com.lims.controller.DashboardController;
import com.lims.controller.FineController;
import com.lims.controller.PublicCatalogController;
import com.lims.service.AiService;
import com.lims.service.BookService;
import com.lims.service.FineService;
import com.lims.service.PublicCatalogCache;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;
import java.util.Map;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * The Phase 1-4 authorization rules as an executable matrix: who may call
 * what. Controllers run against mocked services/JDBC - this test proves
 * the SECURITY layer's decisions, not business logic.
 */
@WebMvcTest(controllers = {PublicCatalogController.class, BookController.class,
    BorrowingController.class, FineController.class, AiController.class, DashboardController.class})
@Import(SecurityConfig.class)
class SecurityMatrixTest {
    @Autowired private MockMvc mvc;
    @MockBean private BookService bookService;
    @MockBean private PublicCatalogCache publicCatalogCache;
    @MockBean private JdbcTemplate jdbc;
    @MockBean private FineService fineService;
    @MockBean private AiService aiService;
    @MockBean private LoginAttemptService loginAttemptService;

    @BeforeEach
    void stubDataLayer() {
        Mockito.lenient().when(bookService.findAll(any(), any(), any(), any(), any(), Mockito.anyBoolean()))
            .thenReturn(List.of());
        Mockito.lenient().when(jdbc.queryForList(anyString(), any(Object[].class)))
            .thenReturn(List.of());
        Mockito.lenient().when(jdbc.query(anyString(), any(RowMapper.class), anyString()))
            .thenReturn(List.of(7L));
        Mockito.lenient().when(aiService.publicChat(anyString(), any()))
            .thenReturn(Map.of("answer", "ok", "intent", "RULES"));
    }

    // ---- guests -----------------------------------------------------------
    @Test
    void guestCanBrowseThePublicCatalogue() throws Exception {
        mvc.perform(get("/api/public/books")).andExpect(status().isOk());
        mvc.perform(get("/api/public/categories")).andExpect(status().isOk());
    }

    @Test
    void guestCanUseThePublicAiChat() throws Exception {
        mvc.perform(post("/api/ai/public-chat")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"question\":\"library rules?\"}"))
            .andExpect(status().isOk());
    }

    @Test
    void guestCannotUseTheMemberCatalogueOrChat() throws Exception {
        mvc.perform(get("/api/books")).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/ai/chat")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"question\":\"my loans?\"}"))
            .andExpect(status().isUnauthorized());
    }

    @Test
    void guestCannotGetEresourceLinks() throws Exception {
        mvc.perform(get("/api/books/7/resource-links"))
            .andExpect(status().isUnauthorized());
    }

    // ---- members ----------------------------------------------------------
    @Test
    @WithMockUser(username = "student@ugrad.iiuc.ac.bd", roles = "STUDENT")
    void memberCanGetEresourceLinks() throws Exception {
        Mockito.when(bookService.findById(7L)).thenReturn(new com.lims.dto.BookResponse(
            7L, "978", "E-book", "1st", 2024, 1L, "e-Books", null, null, List.of(),
            null, 0, 0, "https://example.org/read", "https://example.org/file.pdf"));
        mvc.perform(get("/api/books/7/resource-links"))
            .andExpect(status().isOk())
            .andExpect(content().string(org.hamcrest.Matchers.containsString("example.org/read")));
    }

    @Test
    @WithMockUser(username = "student@ugrad.iiuc.ac.bd", roles = "STUDENT")
    void memberCanReadOwnLoansFinesAndReservations() throws Exception {
        mvc.perform(get("/api/borrowings/my")).andExpect(status().isOk());
        mvc.perform(get("/api/fines/my")).andExpect(status().isOk());
    }

    @Test
    @WithMockUser(username = "student@ugrad.iiuc.ac.bd", roles = "STUDENT")
    void memberCannotReadStaffViews() throws Exception {
        mvc.perform(get("/api/borrowings")).andExpect(status().isForbidden());
        mvc.perform(get("/api/fines/member/5")).andExpect(status().isForbidden());
        mvc.perform(get("/api/dashboard/stats")).andExpect(status().isForbidden());
    }

    @Test
    @WithMockUser(username = "student@ugrad.iiuc.ac.bd", roles = "STUDENT")
    void memberCannotDoStaffWrites() throws Exception {
        mvc.perform(post("/api/borrowings/issue")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"memberId\":7,\"copyId\":3}"))
            .andExpect(status().isForbidden());
        mvc.perform(post("/api/fines/3/payments")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"amount\":5,\"method\":\"CASH\"}"))
            .andExpect(status().isForbidden());
        mvc.perform(post("/api/books")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"isbn\":\"x\",\"title\":\"t\",\"categoryId\":1}"))
            .andExpect(status().isForbidden());
        mvc.perform(delete("/api/books/1"))
            .andExpect(status().isForbidden());
    }

    @Test
    void guestCannotDeleteBooks() throws Exception {
        mvc.perform(delete("/api/books/1"))
            .andExpect(status().isUnauthorized());
    }

    @Test
    @WithMockUser(username = "librarian@lims.local", roles = "LIBRARIAN")
    void librarianCanDeleteBooks() throws Exception {
        mvc.perform(delete("/api/books/1"))
            .andExpect(status().isNoContent());
        Mockito.verify(bookService).delete(1L);
    }

    // ---- staff --------------------------------------------------------------
    @Test
    @WithMockUser(username = "librarian@lims.local", roles = "LIBRARIAN")
    void librarianCanReadStaffViews() throws Exception {
        mvc.perform(get("/api/borrowings")).andExpect(status().isOk());
        mvc.perform(get("/api/fines/member/5")).andExpect(status().isOk());
    }
}
