export interface ApiRateLimit {
  bucket_key: string;
  window_start: string;
  hit_count: number;
  updated_at: string;
}

export type ApiRateLimitInsert = Pick<ApiRateLimit, "bucket_key"> &
  Partial<Omit<ApiRateLimit, "bucket_key">>;

export type ApiRateLimitUpdate = Partial<ApiRateLimit>;
