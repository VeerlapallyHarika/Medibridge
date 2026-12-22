package com.medibridge.ai;

public class AiProviderException extends RuntimeException {
    private final boolean timeout;
    private final boolean clientSafe;
    private final boolean retryable;
    private final String errorCode;

    public AiProviderException(String message, boolean timeout, boolean clientSafe, Throwable cause) {
        this(message, timeout, clientSafe, timeout, null, cause);
    }

    public AiProviderException(String message, boolean timeout, boolean clientSafe) {
        this(message, timeout, clientSafe, timeout, null, null);
    }

    public AiProviderException(String message, boolean timeout, boolean clientSafe, boolean retryable, String errorCode) {
        this(message, timeout, clientSafe, retryable, errorCode, null);
    }

    public AiProviderException(String message, boolean timeout, boolean clientSafe, boolean retryable, String errorCode, Throwable cause) {
        super(message, cause);
        this.timeout = timeout;
        this.clientSafe = clientSafe;
        this.retryable = retryable;
        this.errorCode = errorCode;
    }

    public boolean isTimeout() {
        return timeout;
    }

    public boolean isClientSafe() {
        return clientSafe;
    }

    public boolean isRetryable() {
        return retryable;
    }

    public String getErrorCode() {
        return errorCode;
    }
}
