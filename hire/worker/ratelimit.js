// Fixed-window counter in D1. Times are epoch ms.
export async function hit(env, key, limit, windowSec, now = Date.now()) {
  const windowMs = windowSec * 1000;
  // Reset an expired window, otherwise increment; a fresh row starts at 1.
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
     ON CONFLICT(key) DO UPDATE SET
       window_start = CASE WHEN ?2 - window_start >= ?3 THEN ?2 ELSE window_start END,
       count = CASE WHEN ?2 - window_start >= ?3 THEN 1 ELSE count + 1 END
     RETURNING window_start, count`
  ).bind(key, now, windowMs).first();
  if (row.count > limit) {
    return { allowed: false, retryAfter: Math.max(1, Math.ceil((row.window_start + windowMs - now) / 1000)) };
  }
  return { allowed: true, retryAfter: 0 };
}

// Gives back one hit (e.g. when the work it paid for failed on our side). Never below zero.
export async function refund(env, key) {
  await env.DB.prepare('UPDATE rate_limits SET count = MAX(count - 1, 0) WHERE key=?').bind(key).run();
}
