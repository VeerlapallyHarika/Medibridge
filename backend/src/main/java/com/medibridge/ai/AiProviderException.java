package com.medibridge.ai;

public class AiProviderException extends RuntimeException {
    private final boolean timeout;
    private final boolean clientSafe;

    public AiProviderException(String message, boolean timeout, boolean clientSafe, Throwable cause) {
        super(message, cause);
        this.timeout = timeout;
        this.clientSafe = clientSafe;
    }

    public AiProviderException(String message, boolean timeout, boolean clientSafe) {
        super(message);
        this.timeout = timeout;
        this.clientSafe = clientSafe;
    }

    public boolean isTimeout() {
        return timeout;
    }

    public boolean isClientSafe() {
        return clientSafe;
    }
}
