export interface JwtPayload {
  userId: string;
  email: string;
  tier: string;
}

export interface RequestWithUser extends Request {
  user?: JwtPayload;
}
