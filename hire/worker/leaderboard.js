import { TIERS } from '../public/shared/criteria.js';

const POOL_MS = 30 * 24 * 3600 * 1000;

export async function rankedPool(env, now = Date.now()) {
  const { results } = await env.DB.prepare(
    `SELECT id, hiring_company, confidential, tier, score, created_at FROM submissions
     WHERE deleted_at IS NULL AND tier != 'not_this_time' AND created_at >= ?
     ORDER BY score DESC, created_at ASC, id ASC`
  ).bind(now - POOL_MS).all();
  return results.map((r) => ({
    id: r.id,
    company_display: r.confidential ? 'Stealth company' : r.hiring_company,
    tier: r.tier,
    emoji: TIERS[r.tier]?.emoji ?? '',
    score: r.score,
    created_at: r.created_at,
  }));
}

export async function rankOf(env, id, now = Date.now()) {
  const pool = await rankedPool(env, now);
  const i = pool.findIndex((p) => p.id === id);
  return i < 0 ? null : { rank: i + 1, of: pool.length };
}

// How many different recruiters are behind the pool (one recruiter can rank several roles).
export async function recruiterCount(env, now = Date.now()) {
  const row = await env.DB.prepare(
    `SELECT COUNT(DISTINCT email) AS n FROM submissions
     WHERE deleted_at IS NULL AND tier != 'not_this_time' AND created_at >= ?`
  ).bind(now - POOL_MS).first();
  return row ? row.n : 0;
}
