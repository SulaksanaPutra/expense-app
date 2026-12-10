export const RATE_LIMIT_ACTOR = {
  ANONYMOUS: "anonymous",
} as const;

export type RateLimitActor =
  (typeof RATE_LIMIT_ACTOR)[keyof typeof RATE_LIMIT_ACTOR];

export interface ApiRateLimit {
  bucket_key: string;
  window_start: string;
  hit_count: number;
  updated_at: string;
}

export type ApiRateLimitInsert = Pick<ApiRateLimit, "bucket_key"> &
  Partial<Omit<ApiRateLimit, "bucket_key">>;

export type ApiRateLimitUpdate = Partial<ApiRateLimit>;
