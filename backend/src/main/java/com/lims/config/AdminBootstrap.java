package com.lims.config;

import com.lims.entity.Role;
import com.lims.entity.User;
import com.lims.repository.RoleRepository;
import com.lims.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

/**
 * Creates the very first ADMIN account at startup, because demo accounts
 * with published passwords no longer ship in the migrations. Active only
 * when LIMS_ADMIN_EMAIL and LIMS_ADMIN_PASSWORD are set AND no ADMIN
 * account exists yet; afterwards the variables can (and should) be unset.
 */
@Component
public class AdminBootstrap implements ApplicationRunner {
    private static final Logger log = LoggerFactory.getLogger(AdminBootstrap.class);

    private final UserRepository users;
    private final RoleRepository roles;
    private final PasswordEncoder passwordEncoder;
    private final JdbcTemplate jdbc;
    private final String adminEmail;
    private final String adminPassword;

    public AdminBootstrap(UserRepository users, RoleRepository roles,
                          PasswordEncoder passwordEncoder, JdbcTemplate jdbc,
                          @Value("${lims.bootstrap.admin-email:}") String adminEmail,
                          @Value("${lims.bootstrap.admin-password:}") String adminPassword) {
        this.users = users;
        this.roles = roles;
        this.passwordEncoder = passwordEncoder;
        this.jdbc = jdbc;
        this.adminEmail = adminEmail;
        this.adminPassword = adminPassword;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (adminEmail == null || adminEmail.isBlank()
            || adminPassword == null || adminPassword.isBlank()) {
            return;
        }
        Integer admins = jdbc.queryForObject(
            "SELECT COUNT(*) FROM users u JOIN roles r ON r.role_id = u.role_id WHERE r.role_name = 'ADMIN'",
            Integer.class);
        if (admins != null && admins > 0) {
            log.info("An ADMIN account already exists; bootstrap admin not created.");
            return;
        }
        String email = adminEmail.trim().toLowerCase();
        if (users.findByEmail(email).isPresent()) {
            log.warn("Bootstrap admin email {} already belongs to a non-admin account; not created.", email);
            return;
        }
        Role adminRole = roles.findByName("ADMIN").orElse(null);
        if (adminRole == null) {
            log.warn("ADMIN role not found; bootstrap admin not created.");
            return;
        }
        User user = new User();
        user.setRole(adminRole);
        user.setFullName("System Administrator");
        user.setEmail(email);
        user.setPasswordHash(passwordEncoder.encode(adminPassword));
        user.setActive(true);
        users.save(user);
        log.warn("Bootstrap ADMIN account created for {}. Unset LIMS_ADMIN_EMAIL/LIMS_ADMIN_PASSWORD now.", email);
    }
}
