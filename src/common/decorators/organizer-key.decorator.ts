import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export const OrganizerKey = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string | null => {
    const request = ctx.switchToHttp().getRequest();

    // Check query parameter
    const queryKey = request.query?.k;
    let queryValue: string | null = null;
    if (typeof queryKey === 'string') {
      queryValue = queryKey;
    } else if (Array.isArray(queryKey) && typeof queryKey[0] === 'string') {
      queryValue = queryKey[0];
    }

    // Check header
    const headerKey = request.headers?.['x-organizer-key'];
    let headerValue: string | null = null;
    if (typeof headerKey === 'string') {
      headerValue = headerKey;
    } else if (Array.isArray(headerKey) && typeof headerKey[0] === 'string') {
      headerValue = headerKey[0];
    }

    return queryValue ?? headerValue ?? null;
  },
);
