export class ProviderError extends Error {
  constructor(
    public provider: string,
    message: string,
    public override cause?: unknown,
  ) {
    super(`[${provider}] ${message}`);
    this.name = 'ProviderError';
  }
}

export class RateLimitError extends ProviderError {
  constructor(provider: string, public retryAfterMs?: number) {
    super(provider, `Rate limited${retryAfterMs ? ` (retry after ${retryAfterMs}ms)` : ''}`);
    this.name = 'RateLimitError';
  }
}

export class SessionExpiredError extends ProviderError {
  constructor(provider: string) {
    super(provider, 'Session expired — cần đăng nhập lại');
    this.name = 'SessionExpiredError';
  }
}

export class ValidationError extends Error {
  constructor(message: string, public issues?: unknown) {
    super(message);
    this.name = 'ValidationError';
  }
}

export class PipelineError extends Error {
  constructor(
    public stage: string,
    public itemId: string,
    message: string,
    public override cause?: unknown,
  ) {
    super(`[${stage}:${itemId}] ${message}`);
    this.name = 'PipelineError';
  }
}
