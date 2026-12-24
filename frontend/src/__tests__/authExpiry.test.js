import { describe, it, expect, vi, beforeEach } from 'vitest';
import { handleAuthError } from '../utils/authExpiry';

const err = (status, auth) => ({ response: { status }, config: { headers: { Authorization: auth } } });

describe('handleAuthError', () => {
  const replace = vi.fn();
  beforeEach(() => {
    replace.mockClear();
    Object.defineProperty(window, 'location', { configurable: true, value: { replace } });
    localStorage.setItem('token', 'abc');
  });

  it('يحوّل لصفحة الدخول عند رفض التوكن الحالي', async () => {
    await expect(handleAuthError(err(401, 'Bearer abc'))).rejects.toBeTruthy();
    expect(localStorage.getItem('token')).toBeNull();
    expect(replace).toHaveBeenCalledWith('/login');
  });

  it('يتجاهل 401 بدون توكن أو بتوكن قديم، وبقية الأخطاء', async () => {
    for (const e of [err(401, undefined), err(401, 'Bearer old'), err(403, 'Bearer abc')]) {
      await expect(handleAuthError(e)).rejects.toBeTruthy();
    }
    expect(localStorage.getItem('token')).toBe('abc');
    expect(replace).not.toHaveBeenCalled();
  });
});
