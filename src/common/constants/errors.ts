// API Error interface
export interface APIError {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

// Error codes
export const ErrorCodes = {
  EVENT_NOT_FOUND: 'EVENT_NOT_FOUND',
  EVENT_LOCKED: 'EVENT_LOCKED',
  EVENT_EXPIRED: 'EVENT_EXPIRED',
  MISSING_ORGANIZER_KEY: 'MISSING_ORGANIZER_KEY',
  INVALID_ORGANIZER_KEY: 'INVALID_ORGANIZER_KEY',
  MISSING_VOTE_TOKEN: 'MISSING_VOTE_TOKEN',
  INVALID_VOTE_TOKEN: 'INVALID_VOTE_TOKEN',
  NAME_ALREADY_TAKEN: 'NAME_ALREADY_TAKEN',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  RATE_LIMIT_EXCEEDED: 'RATE_LIMIT_EXCEEDED',
  VOTE_NOT_FOUND: 'VOTE_NOT_FOUND',
  DATE_OPTION_NOT_FOUND: 'DATE_OPTION_NOT_FOUND',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];

// Thai error messages
export const ErrorMessages: Record<string, string> = {
  [ErrorCodes.EVENT_NOT_FOUND]: 'ไม่พบกิจกรรมที่ค้นหา',
  [ErrorCodes.EVENT_LOCKED]: 'กิจกรรมนี้ถูกล็อคแล้ว ไม่สามารถแก้ไขได้',
  [ErrorCodes.EVENT_EXPIRED]: 'กิจกรรมนี้หมดอายุแล้ว',
  [ErrorCodes.MISSING_ORGANIZER_KEY]:
    'ต้องระบุรหัสผู้จัด (organizerKey) ใน query parameter หรือ header',
  [ErrorCodes.INVALID_ORGANIZER_KEY]: 'รหัสผู้จัดไม่ถูกต้อง',
  [ErrorCodes.MISSING_VOTE_TOKEN]: 'ต้องระบุรหัสโหวต (voteToken) ใน header',
  [ErrorCodes.INVALID_VOTE_TOKEN]: 'รหัสโหวตไม่ถูกต้อง',
  [ErrorCodes.NAME_ALREADY_TAKEN]: 'ชื่อนี้ถูกใช้งานแล้วในกิจกรรมนี้',
  [ErrorCodes.VALIDATION_ERROR]: 'ข้อมูลที่ส่งมาไม่ถูกต้อง',
  [ErrorCodes.RATE_LIMIT_EXCEEDED]:
    'ส่งคำขอบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่',
  [ErrorCodes.VOTE_NOT_FOUND]: 'ไม่พบการโหวตที่ค้นหา',
  [ErrorCodes.DATE_OPTION_NOT_FOUND]: 'ไม่พบตัวเลือกวันที่ที่ค้นหา',
  [ErrorCodes.INTERNAL_ERROR]:
    'เกิดข้อผิดพลาดภายในระบบ กรุณาลองใหม่อีกครั้ง',
};
