export async function onRequest(context) {
  const { request, env } = context;

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      },
    });
  }

  try {
    const url = new URL(request.url);
    const token = url.searchParams.get('token');
    if (!token) {
      return new Response(JSON.stringify({ error: 'Missing token' }), { status: 400 });
    }

    const info = await env.DB.prepare("PRAGMA table_info(transactions)").all();
    const fkInfo = await env.DB.prepare("PRAGMA foreign_key_list(transactions)").all();
    const columns = (info.results || []).map(c => c.name);
    const fks = fkInfo.results || [];

    const batchFk = fks.find(fk => (fk.table || '').toLowerCase().includes('batch'));
    let tokenCol = 'batch_token';
    if (batchFk && columns.includes(batchFk.from)) tokenCol = batchFk.from;
    else if (columns.includes('batch_token')) tokenCol = 'batch_token';
    else if (columns.includes('token')) tokenCol = 'token';
    else if (columns.includes('batch_id')) tokenCol = 'batch_id';
    else if (columns.includes('magic_token')) tokenCol = 'magic_token';
    else if (fks.length > 0 && columns.includes(fks[0].from)) tokenCol = fks[0].from;

    // 1. Delete child transactions first
    await env.DB.prepare(`DELETE FROM transactions WHERE "${tokenCol}" = ?`).bind(token).run();

    // 2. Clean up parent batch record
    const activeFk = fks.find(fk => fk.from === tokenCol) || batchFk;
    if (activeFk) {
      try {
        const pInfo = await env.DB.prepare(`PRAGMA table_info("${activeFk.table}")`).all();
        const pCols = pInfo.results || [];
        const toCol = activeFk.to || pCols.find(c => c.pk === 1)?.name || 'id';
        await env.DB.prepare(`DELETE FROM "${activeFk.table}" WHERE "${toCol}" = ?`).bind(token).run();
      } catch (_) {
        // Ignore if shared parent is referenced elsewhere
      }
    }

    return new Response(JSON.stringify({ success: true }), {
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), { 
      status: 500, 
      headers: { 'Content-Type': 'application/json' } 
    });
  }
}