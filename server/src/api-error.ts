import type { ApiErrorResponse } from "share";

export type ApiErrorStatus = 400 | 401 | 403 | 404 | 409 | 429 | 502 | 503;

/** Upstream outages get a longer back-off than the per-minute upstream budget (ADR 0020). */
const RETRY_AFTER_SECONDS: Partial<Record<ApiErrorStatus, number>> = { 429: 60, 503: 120 };

export class ApiError extends Error {
  readonly code: ApiErrorResponse["code"];
  readonly status: ApiErrorStatus;
  readonly retryable: boolean;
  /** Sent as `Retry-After` so crawlers treat the failure as temporary. */
  readonly retryAfterSeconds: number | undefined;

  constructor(
    status: ApiErrorStatus,
    body: Pick<ApiErrorResponse, "code" | "message"> & Partial<Pick<ApiErrorResponse, "retryable">>,
  ) {
    super(body.message);
    this.name = "ApiError";
    this.status = status;
    this.code = body.code;
    this.retryable = body.retryable ?? (status === 429 || status >= 500);
    this.retryAfterSeconds = RETRY_AFTER_SECONDS[status];
  }

  toResponse(): ApiErrorResponse {
    return {
      code: this.code,
      message: this.message,
      retryable: this.retryable,
    };
  }
}
