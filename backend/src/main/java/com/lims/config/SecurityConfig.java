package com.lims.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.util.Arrays;
import java.util.List;

@Configuration
public class SecurityConfig {
    private static final String[] STAFF = { "ADMIN", "LIBRARIAN" };

    @Value("${lims.cors.allowed-origins:http://localhost:5500,http://127.0.0.1:5500}")
    private String allowedOrigins;

    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration configuration = new CorsConfiguration();
        configuration.setAllowedOriginPatterns(Arrays.stream(allowedOrigins.split(","))
            .map(String::trim).filter(origin -> !origin.isEmpty()).toList());
        configuration.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        configuration.setAllowedHeaders(List.of("*"));
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/api/**", configuration);
        return source;
    }

    @Bean
    SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        String[] staffWritePaths = {
            "/api/books/**", "/api/categories/**", "/api/publishers/**",
            "/api/authors/**", "/api/copies/**"
        };
        http.csrf(csrf -> csrf.disable())
            .cors(Customizer.withDefaults())
            .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .httpBasic(Customizer.withDefaults())
            .authorizeHttpRequests(auth -> auth
                .requestMatchers(HttpMethod.POST,
                    "/api/auth/register/request-code", "/api/auth/register/verify",
                    "/api/auth/forgot-password/request-code", "/api/auth/forgot-password/reset").permitAll()
                .requestMatchers(HttpMethod.GET, "/api/public/**").permitAll()
                // E-resource read/download links: signed-in users only.
                .requestMatchers(HttpMethod.GET, "/api/books/*/resource-links").authenticated()
                .requestMatchers(HttpMethod.POST, "/api/ai/public-chat").permitAll()
                .requestMatchers(HttpMethod.POST, "/api/auth/register").hasAnyRole(STAFF)
                .requestMatchers("/api/admin/**").hasRole("ADMIN")

                // Personal history and profile endpoints resolve the authenticated user.
                .requestMatchers(HttpMethod.GET, "/api/members/my-history").authenticated()
                .requestMatchers(HttpMethod.GET, "/api/reservations/my",
                    "/api/borrowings/my", "/api/fines/my", "/api/borrow-requests/my").authenticated()
                .requestMatchers(HttpMethod.GET, "/api/auth/me", "/api/auth/profile", "/api/auth/profile/stats").authenticated()
                .requestMatchers(HttpMethod.PUT, "/api/auth/profile").authenticated()
                .requestMatchers(HttpMethod.POST, "/api/auth/change-password").authenticated()

                // Member directory and member administration are staff-only.
                .requestMatchers("/api/members/**").hasAnyRole(STAFF)
                // Patron directory: department management is staff-only.
                .requestMatchers("/api/departments/**").hasAnyRole(STAFF)
                .requestMatchers("/api/students/**").hasAnyRole(STAFF)
                .requestMatchers("/api/imports/**").hasAnyRole(STAFF)

                // Catalogue writes are staff work; authenticated users may browse.
                .requestMatchers(HttpMethod.POST, staffWritePaths).hasAnyRole(STAFF)
                .requestMatchers(HttpMethod.PUT, staffWritePaths).hasAnyRole(STAFF)
                .requestMatchers(HttpMethod.DELETE, staffWritePaths).hasAnyRole(STAFF)

                // Global circulation, fine, and reservation views expose member data.
                .requestMatchers(HttpMethod.GET, "/api/borrowings", "/api/borrowings/returned").hasAnyRole(STAFF)
                .requestMatchers(HttpMethod.GET, "/api/borrow-requests").hasAnyRole(STAFF)
                .requestMatchers(HttpMethod.POST, "/api/borrow-requests/*/approve",
                    "/api/borrow-requests/*/reject",
                    "/api/borrow-requests/*/rejection-message-suggestion").hasAnyRole(STAFF)
                .requestMatchers(HttpMethod.POST, "/api/borrow-requests",
                    "/api/borrow-requests/*/cancel").authenticated()
                .requestMatchers(HttpMethod.GET, "/api/fines", "/api/fines/member/**").hasAnyRole(STAFF)
                .requestMatchers(HttpMethod.GET, "/api/fines/*/payments").hasAnyRole(STAFF)
                .requestMatchers(HttpMethod.GET, "/api/reservations",
                    "/api/reservations/queue/**", "/api/reservations/ready").hasAnyRole(STAFF)

                // Members renew their own loans (controller enforces ownership).
                .requestMatchers(HttpMethod.POST, "/api/borrowings/my/*/renew").authenticated()
                // Only staff may issue, renew, return, record payments, or waive fines.
                .requestMatchers(HttpMethod.POST,
                    "/api/borrowings/issue", "/api/borrowings/*/renew", "/api/borrowings/*/return")
                    .hasAnyRole(STAFF)
                .requestMatchers(HttpMethod.POST, "/api/fines/*/payments", "/api/fines/*/waive")
                    .hasAnyRole(STAFF)
                .requestMatchers(HttpMethod.POST,
                    "/api/reservations/*/fulfill", "/api/reservations/expire").hasAnyRole(STAFF)

                // Student-submitted reports: members submit and read their own;
                // the controller enforces owner-or-staff on detail/download.
                // The staff inbox list and status changes stay staff-only below.
                .requestMatchers(HttpMethod.POST, "/api/reports/student").authenticated()
                .requestMatchers(HttpMethod.GET, "/api/reports/student/my",
                    "/api/reports/student/*", "/api/reports/student/*/attachment").authenticated()
                .requestMatchers(HttpMethod.POST, "/api/reports/student/*/reject",
                    "/api/reports/student/*/rejection-message-suggestion").hasAnyRole(STAFF)
                .requestMatchers(HttpMethod.PATCH, "/api/reports/student/*/status").hasAnyRole(STAFF)
                .requestMatchers(HttpMethod.DELETE, "/api/reports/student/*").hasAnyRole(STAFF)
                // Request & Feedback: members submit and track their own
                // (controller enforces owner-or-staff); the management list,
                // stats and approve/reject decisions stay staff-only.
                .requestMatchers(HttpMethod.POST, "/api/requests").authenticated()
                .requestMatchers(HttpMethod.GET, "/api/requests",
                    "/api/requests/stats").hasAnyRole(STAFF)
                .requestMatchers(HttpMethod.GET, "/api/requests/my",
                    "/api/requests/*", "/api/requests/*/history").authenticated()
                .requestMatchers(HttpMethod.PATCH, "/api/requests/*/approve",
                    "/api/requests/*/reject").hasAnyRole(STAFF)
                .requestMatchers(HttpMethod.DELETE, "/api/requests/*")
                    .hasAnyRole(STAFF)
                .requestMatchers(HttpMethod.POST,
                    "/api/requests/*/rejection-message-suggestion").hasAnyRole(STAFF)
                .requestMatchers("/api/dashboard/**", "/api/reports/**").hasAnyRole(STAFF)
                .anyRequest().authenticated());
        return http.build();
    }
}
