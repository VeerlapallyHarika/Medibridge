export type ApiErrorCode =
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'VALIDATION_ERROR'
  | 'SERVICE_UNAVAILABLE'
  | 'SERVER_ERROR'
  | 'UNKNOWN_ERROR';

export interface FieldValidationError {
  field: string;
  message: string;
}

export interface ApiError {
  status: number;
  code: ApiErrorCode;
  message: string;
  details?: string;
  fieldErrors?: FieldValidationError[];
  isServiceUnavailable: boolean;
}

export interface PaginatedResponse<T> {
  items: T[];
  totalItems: number;
  totalPages: number;
  page: number;
  pageSize: number;
}

export interface ApiMessageResponse {
  message: string;
  timestamp?: string;
}
