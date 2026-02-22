import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { JwtPayload } from '../interfaces/jwt-payload.interface';

const TIER_ORDER = ['FREE', 'PRO_PERSONAL', 'PRO_TEAM', 'PRO_BUSINESS'];

@Injectable()
export class TierGuard implements CanActivate {
  constructor(private readonly requiredTier: string) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const user = request.user as JwtPayload | undefined;

    if (!user) {
      throw new ForbiddenException({
        error: 'Authentication required',
        code: 'UNAUTHORIZED',
      });
    }

    const userTierIndex = TIER_ORDER.indexOf(user.tier);
    const requiredTierIndex = TIER_ORDER.indexOf(this.requiredTier);

    if (userTierIndex < requiredTierIndex) {
      throw new ForbiddenException({
        error: 'Subscription upgrade required',
        code: 'SUBSCRIPTION_UPGRADE_REQUIRED',
        currentTier: user.tier,
        requiredTier: this.requiredTier,
      });
    }

    return true;
  }
}

// Factory function to create tier guards
export function createTierGuard(tier: string) {
  return new TierGuard(tier);
}
