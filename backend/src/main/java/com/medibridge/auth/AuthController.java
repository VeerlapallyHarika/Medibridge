package com.medibridge.auth;

import com.medibridge.common.ApiMessageResponse;
import com.medibridge.security.AuthenticatedUser;
import com.medibridge.security.SecurityUtils;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    private final AuthService authService;

    public AuthController(AuthService authService) {
        this.authService = authService;
    }

    @PostMapping("/login")
    public AuthDtos.AuthSessionResponse login(@Valid @RequestBody AuthDtos.LoginRequest request) {
        return authService.login(request);
    }

    @PostMapping("/refresh")
    public AuthDtos.AuthSessionResponse refresh(@Valid @RequestBody AuthDtos.RefreshTokenRequest request) {
        return authService.refresh(request);
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout() {
        AuthenticatedUser currentUser = SecurityUtils.requireCurrentUser();
        authService.logout(currentUser);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/me")
    public AuthDtos.AuthUserDto me() {
        AuthenticatedUser currentUser = SecurityUtils.requireCurrentUser();
        return authService.getCurrentUser(currentUser);
    }

    @PostMapping("/register/patient")
    public ResponseEntity<ApiMessageResponse> registerPatient(
            @Valid @RequestBody AuthDtos.PatientRegistrationRequest request
    ) {
        authService.registerPatient(request);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiMessageResponse.of("Patient account created successfully. You may now sign in."));
    }

    @PostMapping("/register/doctor")
    public ResponseEntity<ApiMessageResponse> registerDoctor(
            @Valid @RequestBody AuthDtos.DoctorRegistrationRequest request
    ) {
        authService.registerDoctor(request);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiMessageResponse.of(
                        "Clinician application submitted. Credential verification is pending administrator review."
                ));
    }

    @PostMapping("/forgot-password")
    public ApiMessageResponse forgotPassword(@Valid @RequestBody AuthDtos.ForgotPasswordRequest request) {
        authService.forgotPassword(request);
        return ApiMessageResponse.of(
                "If an account matches that email, password reset instructions have been initiated."
        );
    }

    @PostMapping("/reset-password")
    public ApiMessageResponse resetPassword(@Valid @RequestBody AuthDtos.ResetPasswordRequest request) {
        authService.resetPassword(request);
        return ApiMessageResponse.of("Your password has been updated successfully.");
    }

    @PostMapping("/change-password")
    public ApiMessageResponse changePassword(@Valid @RequestBody AuthDtos.ChangePasswordRequest request) {
        AuthenticatedUser currentUser = SecurityUtils.requireCurrentUser();
        authService.changePassword(currentUser, request);
        return ApiMessageResponse.of("Password updated successfully.");
    }
}
