package com.medibridge.common;

import org.springframework.data.domain.Page;

import java.util.List;

public record PaginatedResponse<T>(
        List<T> items,
        long totalItems,
        int totalPages,
        int page,
        int pageSize
) {
    public static <T> PaginatedResponse<T> fromPage(Page<T> springPage) {
        return new PaginatedResponse<>(
                springPage.getContent(),
                springPage.getTotalElements(),
                springPage.getTotalPages(),
                springPage.getNumber() + 1,
                springPage.getSize()
        );
    }
}
