import { describe, test, expect } from 'vitest';
import { apiApp } from '../routes/auth';

describe('web-server', () => {
  test('GET /ping is ok', async () => {
    const res = await apiApp.request('/ping');
    expect(res.status).toBe(200);
  });
});
