import { describe, expect, it } from 'vitest';
import { ApiError, isSessionNearExpiry } from './api';
import { isSupabaseReady } from './supabase';

describe('ConnectHub Client Core', () => {
  it('ApiError preserves message and HTTP status', () => {
    const err = new ApiError('Unauthorized', 401);
    expect(err.message).toBe('Unauthorized');
    expect(err.status).toBe(401);
    expect(err instanceof Error).toBe(true);
  });

  it('isSupabaseReady returns boolean without throwing when env vars are unset', () => {
    expect(typeof isSupabaseReady).toBe('boolean');
  });

  it('detects sessions within the refresh buffer', () => {
    const nowMs = 1_800_000_000_000;
    expect(isSessionNearExpiry(nowMs / 1000 + 30, nowMs)).toBe(true);
    expect(isSessionNearExpiry(nowMs / 1000 + 120, nowMs)).toBe(false);
    expect(isSessionNearExpiry(undefined, nowMs)).toBe(false);
  });
});
