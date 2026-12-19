package com.medibridge.notification;

import java.time.Instant;

public record NotificationDto(
        String id,
        String title,
        String message,
        String category,
        boolean read,
        String actionUrl,
        Instant createdAt
) {
    public static NotificationDto from(Notification entity) {
        return new NotificationDto(
                entity.getId(),
                entity.getTitle(),
                entity.getMessage(),
                entity.getCategory(),
                entity.isRead(),
                entity.getActionUrl(),
                entity.getCreatedAt()
        );
    }
}
