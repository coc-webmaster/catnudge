// functions/api/delete-batch.js
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Workspace-Key',
};

function detectTokenColumn(columns) {
  if (columns.includes('batch_token')) return 'batch_token';
  if (columns.includes('token')) return 'token';
  if (columns.includes('batch_id')) return 'batch_id';
  if (columns.includes('magic_token')) return 'magic_token';
  return 'batch_token';
}

function findR2Bucket(env) {
  if (!env) return null;
  if (env.RECEIPTS_BUCKET && typeof env.RECEIPTS_BUCKET.delete === 'function') return env.RECEIPTS_BUCKET;
  if (env.RECEIPTS && typeof env.RECEIPTS.delete === 'function') return env.RECEIPTS;
  if (env.R2 && typeof env.R2.delete === 'function') return env.R2;
  if (env.BUCKET && typeof env.BUCKET.delete === 'function') return env.BUCKET;
  for (const val of Object.values(env)) {
    if (val && typeof val.delete === 'function' && typeof val.get === 'function') {
      return val;
    }
  }
  return null;
}

function extractR2Key(receiptUrl) {
  if (!receiptUrl || typeof receiptUrl !== 'string') return null;
  if (receiptUrl.startsWith('blob:') || receiptUrl.startsWith('data:')) return null;

  try {
    const parsed = receiptUrl.startsWith('http')
      ? new URL(receiptUrl)
      : new URL(receiptUrl, 'https://placeholder.local');
    const keyParam = parsed.searchParams.get('key');
    if (keyParam) return decodeURIComponent(keyParam);
    const match = parsed.pathname.match(/\/api\/upload\/(.+)$/);
    return match ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

export async function onRequest(context) {
  const { request, env } = context;

  if (request.method === 'OPTIONS') {
    return new Response(null, { headers: CORS_HEADERS });
  }

  if (request.method !== 'POST' && request.method !== 'DELETE') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  try {
    const url = new URL(request.url);
    const token = url.searchParams.get('token');
    if (!token) {
      return new Response(JSON.stringify({ error: 'Missing token' }), {
        status: 400,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      });
    }

    const info = await env.DB.prepare('PRAGMA table_info(transactions)').all();
    const columns = (info.results || []).map((c) => c.name);
    const tokenCol = detectTokenColumn(columns);
    const hasReceiptUrl = columns.includes('receipt_url');
    const hasWorkspaceCol = columns.includes('workspace_id');

    const workspaceHeader = (request.headers.get('X-Workspace-Key') || '').trim().toLowerCase();
    const requiredCode = (env.BETA_WORKSPACE_CODE || '').trim().toLowerCase();
    if (requiredCode && workspaceHeader !== requiredCode) {
      return new Response(JSON.stringify({ error: 'Unauthorized workspace' }), {
        status: 401,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      });
    }

    const keysToDelete = new Set();
    if (hasReceiptUrl) {
      const selectSql = hasWorkspaceCol && workspaceHeader
        ? `SELECT receipt_url FROM transactions WHERE ${tokenCol} = ? AND (workspace_id = ? OR workspace_id IS NULL OR workspace_id = '')`
        : `SELECT receipt_url FROM transactions WHERE ${tokenCol} = ?`;
      const binds = hasWorkspaceCol && workspaceHeader ? [token, workspaceHeader] : [token];
      const rows = await env.DB.prepare(selectSql).bind(...binds).all();
      for (const row of rows.results || []) {
        const key = extractR2Key(row.receipt_url);
        if (key) keysToDelete.add(key);
      }
    }

    const bucket = findR2Bucket(env);
    let r2Deleted = 0;
    if (bucket && keysToDelete.size > 0) {
      for (const key of keysToDelete) {
        try {
          await bucket.delete(key);
          r2Deleted += 1;
        } catch (r2Err) {
          console.warn('R2 delete warning for key', key, r2Err?.message);
        }
      }
    }

    const deleteTxnSql = hasWorkspaceCol && workspaceHeader
      ? `DELETE FROM transactions WHERE ${tokenCol} = ? AND (workspace_id = ? OR workspace_id IS NULL OR workspace_id = '')`
      : `DELETE FROM transactions WHERE ${tokenCol} = ?`;
    const deleteTxnBinds = hasWorkspaceCol && workspaceHeader ? [token, workspaceHeader] : [token];
    await env.DB.prepare(deleteTxnSql).bind(...deleteTxnBinds).run();

    // Best-effort parent batch cleanup if a batches table exists
    try {
      const batchInfo = await env.DB.prepare('PRAGMA table_info(batches)').all();
      const batchCols = (batchInfo.results || []).map((c) => c.name);
      if (batchCols.length > 0) {
        const batchKeyCol = batchCols.includes('token')
          ? 'token'
          : batchCols.includes('batch_token')
          ? 'batch_token'
          : batchCols.includes('id')
          ? 'id'
          : null;
        if (batchKeyCol) {
          await env.DB.prepare(`DELETE FROM batches WHERE ${batchKeyCol} = ?`).bind(token).run();
        }
      }
    } catch {
      // Ignore if batches table is not present
    }

    return new Response(
      JSON.stringify({ success: true, r2Deleted }),
      {
        headers: {
          ...CORS_HEADERS,
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        },
      }
    );
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }
}