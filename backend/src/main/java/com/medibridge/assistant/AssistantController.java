package com.medibridge.assistant;

import com.medibridge.security.AuthenticatedUser;
import com.medibridge.security.SecurityUtils;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.util.List;

/**
 * Patient-scoped multi-agent assistant API. Identity always comes from the authenticated principal;
 * client-supplied patient identifiers are neither accepted nor trusted.
 */
@RestController
@RequestMapping("/api/v1/patient/assistant")
public class AssistantController {

    private final AssistantOrchestrationService orchestrationService;
    private final AssistantWorkflowService workflowService;

    public AssistantController(
            AssistantOrchestrationService orchestrationService,
            AssistantWorkflowService workflowService
    ) {
        this.orchestrationService = orchestrationService;
        this.workflowService = workflowService;
    }

    @GetMapping("/status")
    public AssistantDtos.AssistantStatus status() {
        return orchestrationService.status();
    }

    @PostMapping("/conversations")
    public ResponseEntity<AssistantDtos.ConversationDto> createConversation(
            @Valid @RequestBody(required = false) AssistantDtos.CreateConversationRequest request
    ) {
        AuthenticatedUser user = SecurityUtils.requireCurrentUser();
        AssistantDtos.ConversationDto conversation = orchestrationService.createConversation(user.getUserId(), request);
        return ResponseEntity.status(HttpStatus.CREATED).body(conversation);
    }

    @GetMapping("/conversations")
    public List<AssistantDtos.ConversationDto> listConversations() {
        return orchestrationService.listConversations(SecurityUtils.requireCurrentUser().getUserId());
    }

    @DeleteMapping("/conversations/{conversationId}")
    public ResponseEntity<Void> deleteConversation(@PathVariable String conversationId) {
        orchestrationService.deleteConversation(
                SecurityUtils.requireCurrentUser().getUserId(), conversationId);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/conversations/{conversationId}/messages")
    public List<AssistantDtos.MessageDto> listMessages(@PathVariable String conversationId) {
        return orchestrationService.listMessages(
                SecurityUtils.requireCurrentUser().getUserId(), conversationId);
    }

    @PostMapping("/conversations/{conversationId}/messages")
    public ResponseEntity<AssistantDtos.AssistantResponse> sendMessage(
            @PathVariable String conversationId,
            @Valid @RequestBody AssistantDtos.SendMessageRequest request
    ) {
        AuthenticatedUser user = SecurityUtils.requireCurrentUser();
        AssistantDtos.AssistantResponse response = orchestrationService.sendMessage(
                user.getUserId(),
                user.getEmail(),
                user.getRole().name(),
                conversationId,
                request
        );
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @GetMapping("/runs/{runId}/workflow")
    public AssistantDtos.WorkflowSnapshot getRunWorkflow(@PathVariable String runId) {
        return workflowService.getWorkflowForRun(
                SecurityUtils.requireCurrentUser().getUserId(), runId);
    }

    @GetMapping("/conversations/{conversationId}/workflow")
    public AssistantDtos.WorkflowSnapshot getConversationWorkflow(@PathVariable String conversationId) {
        return workflowService.getWorkflowForConversation(
                SecurityUtils.requireCurrentUser().getUserId(), conversationId);
    }

    @GetMapping(value = "/conversations/{conversationId}/workflow/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter streamConversationWorkflow(@PathVariable String conversationId) {
        return workflowService.streamConversationWorkflow(
                SecurityUtils.requireCurrentUser().getUserId(), conversationId);
    }

    @PostMapping("/conversations/{conversationId}/runs/cancel")
    public AssistantDtos.WorkflowSnapshot cancelActiveRun(@PathVariable String conversationId) {
        return workflowService.cancelActiveRun(
                SecurityUtils.requireCurrentUser().getUserId(), conversationId);
    }

    @PostMapping("/runs/{runId}/cancel")
    public AssistantDtos.WorkflowSnapshot cancelRun(@PathVariable String runId) {
        return workflowService.cancelRun(
                SecurityUtils.requireCurrentUser().getUserId(), runId);
    }

    @GetMapping("/conversations/{conversationId}/reports")
    public List<AssistantDtos.ConversationReportDto> listConversationReports(@PathVariable String conversationId) {
        return orchestrationService.listConversationReports(
                SecurityUtils.requireCurrentUser().getUserId(),
                conversationId
        );
    }

    @PostMapping(
            value = "/conversations/{conversationId}/reports",
            consumes = MediaType.MULTIPART_FORM_DATA_VALUE
    )
    public ResponseEntity<AssistantDtos.AssistantResponse> uploadReportAndSendMessage(
            @PathVariable String conversationId,
            @RequestParam("file") MultipartFile file,
            @RequestParam(value = "reportType", required = false) String reportType,
            @RequestParam(value = "message", required = false) String message,
            @RequestParam(value = "aiConsentGranted", required = false, defaultValue = "false") boolean aiConsentGranted,
            @RequestParam(value = "locale", required = false) String locale
    ) {
        AuthenticatedUser user = SecurityUtils.requireCurrentUser();
        AssistantDtos.AssistantResponse response = orchestrationService.uploadReportAndMessage(
                user.getUserId(),
                user.getEmail(),
                user.getRole().name(),
                conversationId,
                file,
                reportType,
                message,
                aiConsentGranted,
                locale
        );
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }
}
