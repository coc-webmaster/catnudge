function findR2Bucket(env) {
  if (!env) return null;
  if (env.RECEIPTS_BUCKET && typeof env.RECEIPTS_BUCKET.put === 'function') return env.RECEIPTS_BUCKET;
  if (env.RECEIPTS && typeof env.RECEIPTS.put === 'function') return env.RECEIPTS;
  if (env.R2 && typeof env.R2.put === 'function') return env.R2;
  if (env.BUCKET && typeof env.BUCKET.put === 'function') return env.BUCKET;
  for (const val of Object.values(env)) {
    if (val && typeof val.put === 'function' && typeof val.get === 'function') {
      return val;
    }
  }
  return null;
}

function extensionFromMime(mime) {
  const map = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/heic': 'heic',
    'image/heif': 'heif',
    'image/gif': 'gif'
  };
  return map[(mime || '').toLowerCase()] || 'jpg';
}

export async function onRequest(context) {
  const { request, env } = context;

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      },
    });
  }

  // GET /api/upload?key=receipts/... -> Serve stored receipt from R2
  if (request.method === 'GET') {
    try {
      const url = new URL(request.url);
      const key = url.searchParams.get('key');
      if (!key) {
        return new Response(JSON.stringify({ error: 'Missing key' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' }
        });
      }

      const bucket = findR2Bucket(env);
      if (!bucket) {
        return new Response(JSON.stringify({ error: 'R2 bucket binding not found' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' }
        });
      }

      const obj = await bucket.get(key);
      if (!obj) {
        return new Response('Receipt not found', { status: 404 });
      }

      const headers = new Headers();
      obj.writeHttpMetadata(headers);
      headers.set('etag', obj.httpEtag);
      headers.set('Cache-Control', 'public, max-age=86400');
      if (!headers.get('Content-Type')) {
        headers.set('Content-Type', 'image/jpeg');
      }

      return new Response(obj.body, { headers });
    } catch (err) {
      return new Response(JSON.stringify({ error: err.message }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      });
    }
  }

  // POST /api/upload -> Upload file to R2 and save receipt_url in D1
  if (request.method === 'POST') {
    try {
      const formData = await request.formData();
      const file = formData.get('file');
      const transactionId = formData.get('transaction_id');

      if (!file || typeof file.arrayBuffer !== 'function') {
        return new Response(JSON.stringify({ error: 'Missing file upload' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' }
        });
      }

      const bucket = findR2Bucket(env);
      if (!bucket) {
        return new Response(JSON.stringify({ error: 'R2 bucket binding not configured in Pages settings' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' }
        });
      }

      const ext = extensionFromMime(file.type);
      const safeTxn = String(transactionId || 'unlinked').replace(/[^a-zA-Z0-9_-]/g, '_');
      const key = `receipts/${safeTxn}_${Date.now()}.${ext}`;
      const arrayBuffer = await file.arrayBuffer();

      await bucket.put(key, arrayBuffer, {
        httpMetadata: {
          contentType: file.type || 'image/jpeg'
        }
      });

      const receiptUrl = `/api/upload?key=${encodeURIComponent(key)}`;

      // Persist receipt_url on the transaction in D1 if transaction_id is provided
      if (transactionId && env.DB) {
        const info = await env.DB.prepare("PRAGMA table_info(transactions)").all();
        const columns = (info.results || []).map(c => c.name);
        if (columns.includes('receipt_url')) {
          await env.DB.prepare(
            `UPDATE transactions SET receipt_url = ? WHERE id = ?`
          ).bind(receiptUrl, transactionId).run();
        }
      }

      return new Response(JSON.stringify({ receiptUrl, key }), {
        headers: { 'Content-Type': 'application/json' }
      });
    } catch (err) {
      return new Response(JSON.stringify({ error: err.message }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      });
    }
  }

  return new Response(JSON.stringify({ error: 'Method not allowed' }), {
    status: 405,
    headers: { 'Content-Type': 'application/json' }
  });
}