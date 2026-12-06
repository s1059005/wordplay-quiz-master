/**
 * Wordplay Quiz Master - Cloudflare D1 雲端資料庫 API
 *
 * 端點：
 * - GET /health      健康檢查
 * - GET /api/users   取得所有玩家與單字進度
 * - PUT /api/users   儲存所有玩家與單字進度
 */

const ALLOWED_ORIGINS = new Set([
  'https://wordplay.smallken.site',
  'http://localhost:8080',
  'http://localhost:5173',
  'http://127.0.0.1:8080',
  'http://127.0.0.1:5173',
]);

const DEFAULT_SPACE_KEY = 'default';
const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2MB 上限

function buildCorsHeaders(request) {
  const origin = request.headers.get('Origin') || '';
  const allowOrigin = ALLOWED_ORIGINS.has(origin) ? origin : 'https://wordplay.smallken.site';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

function jsonResponse(body, status, corsHeaders) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders,
    },
  });
}

export default {
  async fetch(request, env) {
    const corsHeaders = buildCorsHeaders(request);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const url = new URL(request.url);

    if (url.pathname === '/health' && request.method === 'GET') {
      return jsonResponse({ ok: true, service: 'wordplay-sync-api' }, 200, corsHeaders);
    }

    if (url.pathname !== '/api/users') {
      return jsonResponse({ error: 'Not Found' }, 404, corsHeaders);
    }

    try {
      if (request.method === 'GET') {
        const row = await env.DB.prepare(
          'SELECT data, updated_at FROM sync_spaces WHERE space_key = ?'
        )
          .bind(DEFAULT_SPACE_KEY)
          .first();

        if (!row) {
          return jsonResponse({ users: [], updatedAt: null }, 200, corsHeaders);
        }

        let users = [];
        try {
          const parsed = JSON.parse(row.data);
          users = Array.isArray(parsed) ? parsed : [];
        } catch {
          users = [];
        }

        return jsonResponse(
          {
            users,
            updatedAt: Number(row.updated_at),
          },
          200,
          corsHeaders
        );
      }

      if (request.method === 'PUT') {
        const rawText = await request.text();
        if (rawText.length > MAX_BODY_BYTES) {
          return jsonResponse({ error: 'Payload too large (max 2MB)' }, 413, corsHeaders);
        }

        let payload;
        try {
          payload = JSON.parse(rawText);
        } catch {
          return jsonResponse({ error: 'Invalid JSON body' }, 400, corsHeaders);
        }

        if (!payload || !Array.isArray(payload.users)) {
          return jsonResponse({ error: 'Body must contain a users array' }, 400, corsHeaders);
        }

        const now = Date.now();
        const serialized = JSON.stringify(payload.users);

        await env.DB.prepare(
          `INSERT INTO sync_spaces (space_key, data, updated_at, created_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(space_key) DO UPDATE SET
             data = excluded.data,
             updated_at = excluded.updated_at`
        )
          .bind(DEFAULT_SPACE_KEY, serialized, now, now)
          .run();

        return jsonResponse({ ok: true, updatedAt: now }, 200, corsHeaders);
      }

      return jsonResponse({ error: 'Method Not Allowed' }, 405, corsHeaders);
    } catch (err) {
      return jsonResponse(
        { error: 'Internal Server Error', detail: err instanceof Error ? err.message : String(err) },
        500,
        corsHeaders
      );
    }
  },
};
