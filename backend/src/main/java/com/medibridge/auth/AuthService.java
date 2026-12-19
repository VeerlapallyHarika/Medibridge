package com.medibridge.auth;

import com.medibridge.audit.AuditService;
import com.medibridge.config.AppProperties;
import com.medibridge.config.JsonHelper;
import com.medibridge.doctor.DoctorProfile;
import com.medibridge.doctor.DoctorProfileRepository;
import com.medibridge.exception.BadRequestException;
import com.medibridge.exception.ConflictException;
import com.medibridge.hospital.Hospital;
import com.medibridge.hospital.HospitalRepository;
import com.medibridge.patient.PatientProfile;
import com.medibridge.patient.PatientProfileRepository;
import com.medibridge.security.AuthenticatedUser;
import com.medibridge.security.JwtService;
import com.medibridge.user.User;
import com.medibridge.user.UserRepository;
import com.medibridge.user.UserRole;
import com.medibridge.user.UserSettings;
import com.medibridge.user.UserSettingsRepository;
import com.medibridge.user.UserStatus;
import com.medibridge.user.VerificationStatus;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.regex.Pattern;

@Service
public class AuthService {

    private static final Pattern PASSWORD_POLICY = Pattern.compile(
            "^(?=.*[A-Z])(?=.*[a-z])(?=.*\\d)(?=.*[^A-Za-z0-9]).{10,}$"
    );

    private final UserRepository userRepository;
    private final UserSettingsRepository userSettingsRepository;
    private final PatientProfileRepository patientProfileRepository;
    private final DoctorProfileRepository doctorProfileRepository;
    private final HospitalRepository hospitalRepository;
    private final RefreshTokenRepository refreshTokenRepository;
    private final PasswordResetTokenRepository passwordResetTokenRepository;
    private final PasswordEncoder passwordEncoder;
    private final AuthenticationManager authenticationManager;
    private final JwtService jwtService;
    private final AppProperties appProperties;
    private final JsonHelper jsonHelper;
    private final AuditService auditService;

    public AuthService(
            UserRepository userRepository,
            UserSettingsRepository userSettingsRepository,
            PatientProfileRepository patientProfileRepository,
            DoctorProfileRepository doctorProfileRepository,
            HospitalRepository hospitalRepository,
            RefreshTokenRepository refreshTokenRepository,
            PasswordResetTokenRepository passwordResetTokenRepository,
            PasswordEncoder passwordEncoder,
            AuthenticationManager authenticationManager,
            JwtService jwtService,
            AppProperties appProperties,
            JsonHelper jsonHelper,
            AuditService auditService
    ) {
        this.userRepository = userRepository;
        this.userSettingsRepository = userSettingsRepository;
        this.patientProfileRepository = patientProfileRepository;
        this.doctorProfileRepository = doctorProfileRepository;
        this.hospitalRepository = hospitalRepository;
        this.refreshTokenRepository = refreshTokenRepository;
        this.passwordResetTokenRepository = passwordResetTokenRepository;
        this.passwordEncoder = passwordEncoder;
        this.authenticationManager = authenticationManager;
        this.jwtService = jwtService;
        this.appProperties = appProperties;
        this.jsonHelper = jsonHelper;
        this.auditService = auditService;
    }

    @Transactional
    public AuthDtos.AuthSessionResponse login(AuthDtos.LoginRequest request) {
        authenticationManager.authenticate(
                new UsernamePasswordAuthenticationToken(request.email().trim().toLowerCase(), request.password())
        );

        User user = userRepository.findByEmailIgnoreCase(request.email().trim())
                .orElseThrow(() -> new BadCredentialsException("Invalid credentials"));

        user.setLastLoginAt(Instant.now());
        userRepository.save(user);

        AuthenticatedUser principal = new AuthenticatedUser(user);
        String accessToken = jwtService.generateAccessToken(principal);
        String rawRefreshToken = issueRefreshToken(user.getId());

        auditService.recordEvent(
                user.getId(),
                user.getEmail(),
                user.getRole().name(),
                "AUTH_LOGIN",
                "USER",
                user.getId(),
                "INFO",
                "SUCCESS",
                "User authenticated successfully"
        );

        return new AuthDtos.AuthSessionResponse(
                accessToken,
                rawRefreshToken,
                "Bearer",
                jwtService.getAccessTokenExpirationSeconds(),
                toAuthUserDto(user)
        );
    }

    @Transactional
    public AuthDtos.AuthSessionResponse refresh(AuthDtos.RefreshTokenRequest request) {
        String tokenHash = jwtService.sha256Hex(request.refreshToken());
        RefreshToken existing = refreshTokenRepository.findByTokenHashAndRevokedFalse(tokenHash)
                .orElseThrow(() -> new BadCredentialsException("Invalid refresh token"));

        if (existing.getExpiresAt().isBefore(Instant.now())) {
            existing.setRevoked(true);
            refreshTokenRepository.save(existing);
            throw new BadCredentialsException("Refresh token expired");
        }

        User user = userRepository.findById(existing.getUserId())
                .orElseThrow(() -> new BadCredentialsException("Account no longer exists"));
        if (user.getAccountStatus() == UserStatus.SUSPENDED) {
            throw new BadCredentialsException("Account is suspended");
        }

        existing.setRevoked(true);
        refreshTokenRepository.save(existing);

        String accessToken = jwtService.generateAccessToken(new AuthenticatedUser(user));
        String rotatedRefresh = issueRefreshToken(user.getId());

        return new AuthDtos.AuthSessionResponse(
                accessToken,
                rotatedRefresh,
                "Bearer",
                jwtService.getAccessTokenExpirationSeconds(),
                toAuthUserDto(user)
        );
    }

    @Transactional
    public void logout(AuthenticatedUser currentUser) {
        refreshTokenRepository.revokeAllForUser(currentUser.getUserId());
        auditService.recordEvent(
                currentUser.getUserId(),
                currentUser.getEmail(),
                currentUser.getRole().name(),
                "AUTH_LOGOUT",
                "USER",
                currentUser.getUserId(),
                "INFO",
                "SUCCESS",
                "Refresh tokens revoked on logout"
        );
    }

    @Transactional(readOnly = true)
    public AuthDtos.AuthUserDto getCurrentUser(AuthenticatedUser currentUser) {
        User user = userRepository.findById(currentUser.getUserId())
                .orElseThrow(() -> new BadCredentialsException("User not found"));
        return toAuthUserDto(user);
    }

    @Transactional
    public void registerPatient(AuthDtos.PatientRegistrationRequest request) {
        validatePasswordPair(request.password(), request.confirmPassword());
        String normalizedEmail = request.email().trim().toLowerCase();
        if (userRepository.existsByEmailIgnoreCase(normalizedEmail)) {
            throw new ConflictException("An account with this email address already exists.");
        }

        User user = new User();
        user.setEmail(normalizedEmail);
        user.setPasswordHash(passwordEncoder.encode(request.password()));
        user.setFullName(request.fullName().trim());
        user.setPhone(request.phone().trim());
        user.setRole(UserRole.PATIENT);
        user.setAccountStatus(UserStatus.ACTIVE);
        user.setVerificationStatus(VerificationStatus.VERIFIED);
        user.setEmailVerified(false);
        user = userRepository.save(user);

        UserSettings settings = new UserSettings();
        settings.setUserId(user.getId());
        userSettingsRepository.save(settings);

        PatientProfile profile = new PatientProfile();
        profile.setUserId(user.getId());
        profile.setDateOfBirth(request.dateOfBirth());
        profile.setGender(request.gender());
        patientProfileRepository.save(profile);

        auditService.recordEvent(
                user.getId(),
                user.getEmail(),
                UserRole.PATIENT.name(),
                "PATIENT_REGISTERED",
                "USER",
                user.getId(),
                "INFO",
                "SUCCESS",
                "Patient account registered"
        );
    }

    @Transactional
    public void registerDoctor(AuthDtos.DoctorRegistrationRequest request) {
        validatePasswordPair(request.password(), request.confirmPassword());
        String normalizedEmail = request.email().trim().toLowerCase();
        if (userRepository.existsByEmailIgnoreCase(normalizedEmail)) {
            throw new ConflictException("An account with this email address already exists.");
        }

        String licenseNumber = request.medicalLicenseNumber().trim();
        String licensingAuthority = request.licensingAuthority().trim();
        doctorProfileRepository.findByMedicalLicenseNumberAndLicensingAuthority(licenseNumber, licensingAuthority)
                .ifPresent(existing -> {
                    if (existing.isRegistered()) {
                        throw new ConflictException("A registered MediBridge doctor profile already exists for this medical license. Please sign in or contact support.");
                    }
                    // Directory listing exists: allow registration (separate account). No automatic linking/grant.
                    // The clinician can submit a claim request after signing in; linking occurs only after
                    // identity and credential verification via controlled admin workflow.
                });

        User user = new User();
        user.setEmail(normalizedEmail);
        user.setPasswordHash(passwordEncoder.encode(request.password()));
        user.setFullName(request.fullName().trim());
        user.setPhone(request.phone().trim());
        user.setRole(UserRole.DOCTOR);
        user.setAccountStatus(UserStatus.PENDING_VERIFICATION);
        user.setVerificationStatus(VerificationStatus.PENDING);
        user.setEmailVerified(false);
        user = userRepository.save(user);

        UserSettings settings = new UserSettings();
        settings.setUserId(user.getId());
        userSettingsRepository.save(settings);

        DoctorProfile profile = new DoctorProfile();
        profile.setUserId(user.getId());
        profile.setSpecialty(request.specialty().trim());
        profile.setQualifications(request.qualifications().trim());
        profile.setMedicalLicenseNumber(request.medicalLicenseNumber().trim());
        profile.setLicensingAuthority(request.licensingAuthority().trim());
        profile.setYearsOfExperience(request.yearsOfExperience());
        profile.setCity(request.city().trim());
        profile.setRequestedHospitalName(
                request.hospitalName() != null ? request.hospitalName().trim() : null
        );
        profile.setListingType(DoctorProfile.LISTING_REGISTERED);
        profile.setClaimStatus(DoctorProfile.CLAIM_CLAIMED);
        profile.setMediBridgeRegistered(true);
        profile.setMediBridgeCredentialVerified(false);
        profile.setLiveMediBridgeAvailability(false);
        profile.setBookingEnabled(false);
        profile.setConsultationModesJson(jsonHelper.toJson(List.of("IN_PERSON")));
        profile.setVerificationStatus(VerificationStatus.PENDING);
        doctorProfileRepository.save(profile);

        auditService.recordEvent(
                user.getId(),
                user.getEmail(),
                UserRole.DOCTOR.name(),
                "DOCTOR_REGISTERED",
                "DOCTOR_PROFILE",
                profile.getId(),
                "INFO",
                "SUCCESS",
                "Doctor account registered pending license verification"
        );
    }

    @Transactional
    public void forgotPassword(AuthDtos.ForgotPasswordRequest request) {
        userRepository.findByEmailIgnoreCase(request.email().trim()).ifPresent(user -> {
            String rawToken = jwtService.generateOpaqueToken();
            PasswordResetToken resetToken = new PasswordResetToken();
            resetToken.setUserId(user.getId());
            resetToken.setTokenHash(jwtService.sha256Hex(rawToken));
            resetToken.setExpiresAt(Instant.now().plusSeconds(1800));
            passwordResetTokenRepository.save(resetToken);

            auditService.recordEvent(
                    user.getId(),
                    user.getEmail(),
                    user.getRole().name(),
                    "PASSWORD_RESET_REQUESTED",
                    "USER",
                    user.getId(),
                    "INFO",
                    "SUCCESS",
                    "Password reset token issued"
            );
        });
    }

    @Transactional
    public void resetPassword(AuthDtos.ResetPasswordRequest request) {
        validatePasswordPair(request.newPassword(), request.confirmPassword());
        String tokenHash = jwtService.sha256Hex(request.token().trim());
        PasswordResetToken resetToken = passwordResetTokenRepository.findByTokenHashAndUsedFalse(tokenHash)
                .orElseThrow(() -> new BadRequestException("Invalid or already used password reset token."));

        if (resetToken.getExpiresAt().isBefore(Instant.now())) {
            throw new BadRequestException("Password reset token has expired.");
        }

        User user = userRepository.findById(resetToken.getUserId())
                .orElseThrow(() -> new BadRequestException("Associated account not found."));
        user.setPasswordHash(passwordEncoder.encode(request.newPassword()));
        userRepository.save(user);

        resetToken.setUsed(true);
        passwordResetTokenRepository.save(resetToken);
        refreshTokenRepository.revokeAllForUser(user.getId());

        auditService.recordEvent(
                user.getId(),
                user.getEmail(),
                user.getRole().name(),
                "PASSWORD_RESET_COMPLETED",
                "USER",
                user.getId(),
                "WARNING",
                "SUCCESS",
                "Password reset completed via token"
        );
    }

    @Transactional
    public void changePassword(AuthenticatedUser currentUser, AuthDtos.ChangePasswordRequest request) {
        validatePasswordPair(request.newPassword(), request.confirmPassword());
        User user = userRepository.findById(currentUser.getUserId())
                .orElseThrow(() -> new BadRequestException("Account not found."));

        if (!passwordEncoder.matches(request.currentPassword(), user.getPasswordHash())) {
            throw new BadRequestException("Current password is incorrect.");
        }

        user.setPasswordHash(passwordEncoder.encode(request.newPassword()));
        userRepository.save(user);
        refreshTokenRepository.revokeAllForUser(user.getId());

        auditService.recordEvent(
                user.getId(),
                user.getEmail(),
                user.getRole().name(),
                "PASSWORD_CHANGED",
                "USER",
                user.getId(),
                "INFO",
                "SUCCESS",
                "User changed account password"
        );
    }

    public AuthDtos.AuthUserDto toAuthUserDto(User user) {
        String hospitalName = null;
        if (user.getHospitalId() != null) {
            hospitalName = hospitalRepository.findById(user.getHospitalId())
                    .map(Hospital::getName)
                    .orElse(null);
        }
        return new AuthDtos.AuthUserDto(
                user.getId(),
                user.getEmail(),
                user.getFullName(),
                user.getRole(),
                user.getVerificationStatus(),
                user.getAvatarUrl(),
                user.getHospitalId(),
                hospitalName,
                user.isEmailVerified(),
                user.getLastLoginAt()
        );
    }

    private String issueRefreshToken(String userId) {
        String rawToken = jwtService.generateOpaqueToken();
        RefreshToken token = new RefreshToken();
        token.setUserId(userId);
        token.setTokenHash(jwtService.sha256Hex(rawToken));
        token.setExpiresAt(Instant.now().plusMillis(appProperties.getJwt().getRefreshTokenExpirationMs()));
        refreshTokenRepository.save(token);
        return rawToken;
    }

    private void validatePasswordPair(String password, String confirmPassword) {
        if (!password.equals(confirmPassword)) {
            throw new BadRequestException("Passwords do not match.");
        }
        if (!PASSWORD_POLICY.matcher(password).matches()) {
            throw new BadRequestException(
                    "Password must be at least 10 characters and include uppercase, lowercase, number, and special character."
            );
        }
    }
}
