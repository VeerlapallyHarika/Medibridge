package com.medibridge.auth;

import com.medibridge.user.UserRole;
import com.medibridge.user.VerificationStatus;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.time.LocalDate;

public final class AuthDtos {

    private AuthDtos() {}

    public record AuthUserDto(
            String id,
            String email,
            String fullName,
            UserRole role,
            VerificationStatus verificationStatus,
            String avatarUrl,
            String hospitalId,
            String hospitalName,
            boolean emailVerified,
            Instant lastLoginAt
    ) {}

    public record AuthSessionResponse(
            String accessToken,
            String refreshToken,
            String tokenType,
            long expiresIn,
            AuthUserDto user
    ) {}

    public record LoginRequest(
            @NotBlank(message = "Email is required") @Email(message = "Enter a valid email address") String email,
            @NotBlank(message = "Password is required") String password,
            Boolean rememberMe
    ) {}

    public record RefreshTokenRequest(
            @NotBlank(message = "Refresh token is required") String refreshToken
    ) {}

    public record PatientRegistrationRequest(
            @NotBlank(message = "Full name is required") @Size(min = 2, max = 255) String fullName,
            @NotBlank(message = "Email is required") @Email(message = "Enter a valid email address") String email,
            @NotBlank(message = "Phone number is required") @Size(min = 7, max = 40) String phone,
            @NotNull(message = "Date of birth is required") LocalDate dateOfBirth,
            @NotBlank(message = "Gender is required") String gender,
            @NotBlank(message = "Password is required") String password,
            @NotBlank(message = "Password confirmation is required") String confirmPassword,
            @AssertTrue(message = "You must accept the Terms of Service") boolean acceptTerms,
            @AssertTrue(message = "You must acknowledge the Privacy Policy") boolean acceptPrivacy
    ) {}

    public record DoctorRegistrationRequest(
            @NotBlank(message = "Full name is required") @Size(min = 2, max = 255) String fullName,
            @NotBlank(message = "Email is required") @Email(message = "Enter a valid email address") String email,
            @NotBlank(message = "Phone number is required") @Size(min = 7, max = 40) String phone,
            @NotBlank(message = "Medical license number is required") String medicalLicenseNumber,
            @NotBlank(message = "Licensing authority is required") String licensingAuthority,
            @NotBlank(message = "Primary specialty is required") String specialty,
            @Min(0) @Max(70) int yearsOfExperience,
            @NotBlank(message = "Qualifications are required") String qualifications,
            String hospitalName,
            @NotBlank(message = "City is required") String city,
            @NotBlank(message = "Password is required") String password,
            @NotBlank(message = "Password confirmation is required") String confirmPassword,
            @AssertTrue(message = "You must accept the Terms of Service") boolean acceptTerms,
            @AssertTrue(message = "You must consent to credential verification") boolean acceptMedicalVerificationConsent
    ) {}

    public record ForgotPasswordRequest(
            @NotBlank(message = "Email is required") @Email(message = "Enter a valid email address") String email
    ) {}

    public record ResetPasswordRequest(
            @NotBlank(message = "Reset token is required") String token,
            @NotBlank(message = "New password is required") String newPassword,
            @NotBlank(message = "Password confirmation is required") String confirmPassword
    ) {}

    public record ChangePasswordRequest(
            @NotBlank(message = "Current password is required") String currentPassword,
            @NotBlank(message = "New password is required") String newPassword,
            @NotBlank(message = "Password confirmation is required") String confirmPassword
    ) {}
}
