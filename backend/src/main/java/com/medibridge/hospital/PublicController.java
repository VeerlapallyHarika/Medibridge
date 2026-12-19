package com.medibridge.hospital;

import com.medibridge.common.ApiMessageResponse;
import com.medibridge.common.PaginatedResponse;
import jakarta.validation.Valid;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.List;

@RestController
@RequestMapping("/api/v1/public")
public class PublicController {

    private final PublicDirectoryService directoryService;

    public PublicController(PublicDirectoryService directoryService) {
        this.directoryService = directoryService;
    }

    @GetMapping("/hospitals")
    public PaginatedResponse<HospitalDtos.HospitalDto> searchHospitals(
            @RequestParam(required = false) String query,
            @RequestParam(required = false) String city,
            @RequestParam(required = false) String specialty,
            @RequestParam(required = false) String type,
            @RequestParam(required = false) Boolean emergencyAvailable,
            @RequestParam(required = false) Boolean verifiedOnly,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "12") int pageSize
    ) {
        return directoryService.searchHospitals(
                query, city, specialty, type, emergencyAvailable, verifiedOnly, page, pageSize
        );
    }

    @GetMapping("/hospitals/{id}")
    public HospitalDtos.HospitalDto getHospital(@PathVariable String id) {
        return directoryService.getHospitalById(id);
    }

    @GetMapping("/doctors")
    public PaginatedResponse<HospitalDtos.DoctorDto> searchDoctors(
            @RequestParam(required = false) String query,
            @RequestParam(required = false) String specialty,
            @RequestParam(required = false) String city,
            @RequestParam(required = false) String hospitalId,
            @RequestParam(required = false) String mode,
            @RequestParam(required = false) Boolean acceptingNewPatients,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "12") int pageSize
    ) {
        return directoryService.searchDoctors(
                query, specialty, city, hospitalId, mode, acceptingNewPatients, page, pageSize
        );
    }

    @GetMapping("/doctors/{id}")
    public HospitalDtos.DoctorDto getDoctor(@PathVariable String id) {
        return directoryService.getDoctorById(id);
    }

    @GetMapping("/doctors/{id}/slots")
    public List<HospitalDtos.TimeSlotOptionDto> getDoctorSlots(
            @PathVariable String id,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
            @RequestParam(required = false) String mode
    ) {
        return directoryService.getAvailableSlots(id, date, mode);
    }

    @PostMapping("/contact")
    public ResponseEntity<ApiMessageResponse> submitContact(
            @Valid @RequestBody HospitalDtos.ContactInquiryRequest request
    ) {
        directoryService.submitContactInquiry(request);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiMessageResponse.of(
                        "Your inquiry has been received. Our operations team will respond via email."
                ));
    }
}
