import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export const VoteToken = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string | null => {
    const request = ctx.switchToHttp().getRequest();
    const headerKey = request.headers?.['x-vote-token'];

    if (typeof headerKey === 'string') {
      return headerKey;
    }

    if (Array.isArray(headerKey) && typeof headerKey[0] === 'string') {
      return headerKey[0];
    }

    return null;
  },
);
