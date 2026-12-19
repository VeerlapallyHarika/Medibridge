package com.medibridge.consent;

import com.medibridge.appointment.AppointmentRepository;
import com.medibridge.appointment.AppointmentStatus;
import com.medibridge.config.JsonHelper;
import com.medibridge.exception.UnauthorizedAccessException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

@Service
public class ConsentService {

    private final ConsentRecordRepository consentRecordRepository;
    private final AppointmentRepository appointmentRepository;
    private final JsonHelper jsonHelper;

    public ConsentService(
            ConsentRecordRepository consentRecordRepository,
            AppointmentRepository appointmentRepository,
            JsonHelper jsonHelper
    ) {
        this.consentRecordRepository = consentRecordRepository;
        this.appointmentRepository = appointmentRepository;
        this.jsonHelper = jsonHelper;
    }

    @Transactional
    public void grantAppointmentConsent(
            String patientId,
            String doctorId,
            String appointmentId,
            List<String> sharedReportIds
    ) {
        ConsentRecord record = new ConsentRecord();
        record.setPatientId(patientId);
        record.setDoctorId(doctorId);
        record.setAppointmentId(appointmentId);
        record.setConsentScope(
                sharedReportIds != null && !sharedReportIds.isEmpty()
                        ? "HEALTH_PROFILE,APPOINTMENT_HISTORY,SHARED_REPORTS"
                        : "HEALTH_PROFILE,APPOINTMENT_HISTORY"
        );
        record.setSharedReportIdsJson(jsonHelper.toJson(sharedReportIds != null ? sharedReportIds : List.of()));
        record.setActive(true);
        consentRecordRepository.save(record);
    }

    @Transactional(readOnly = true)
    public void assertDoctorAuthorizedForPatient(String doctorId, String patientId) {
        boolean hasConsent = consentRecordRepository.existsByPatientIdAndDoctorIdAndActiveTrue(patientId, doctorId);
        if (hasConsent) {
            return;
        }
        boolean hasActiveAppointment = appointmentRepository.existsByDoctorIdAndPatientIdAndStatusIn(
                doctorId,
                patientId,
                List.of(AppointmentStatus.REQUESTED, AppointmentStatus.CONFIRMED, AppointmentStatus.COMPLETED)
        );
        if (!hasActiveAppointment) {
            throw new UnauthorizedAccessException(
                    "Access denied. You do not have active patient consent or consultation authorization."
            );
        }
    }

    @Transactional(readOnly = true)
    public List<String> getAuthorizedReportIds(String doctorId, String patientId) {
        List<ConsentRecord> records = consentRecordRepository.findByPatientIdAndDoctorIdAndActiveTrue(patientId, doctorId);
        Set<String> reportIds = new LinkedHashSet<>();
        for (ConsentRecord rec : records) {
            reportIds.addAll(jsonHelper.toStringList(rec.getSharedReportIdsJson()));
        }
        return List.copyOf(reportIds);
    }

    @Transactional(readOnly = true)
    public List<ConsentRecord> getActiveConsentsForDoctor(String doctorId) {
        return consentRecordRepository.findByDoctorIdAndActiveTrueOrderByGrantedAtDesc(doctorId);
    }
}
