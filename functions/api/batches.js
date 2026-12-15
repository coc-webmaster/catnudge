export async function onRequestGet(context) {
  const { env } = context;

  try {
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

    let joinClause = '';
    let parentNameCol = null;
    const activeFk = fks.find(fk => fk.from === tokenCol) || batchFk;

    if (activeFk) {
      const pInfo = await env.DB.prepare(`PRAGMA table_info("${activeFk.table}")`).all();
      const pCols = pInfo.results || [];
      const toCol = activeFk.to || pCols.find(c => c.pk === 1)?.name || 'id';
      parentNameCol = pCols.map(c => c.name).find(n => ['client_name', 'company_name', 'name', 'title'].includes(n.toLowerCase()));
      if (parentNameCol) {
        joinClause = `LEFT JOIN "${activeFk.table}" p ON t."${activeFk.from}" = p."${toCol}"`;
      }
    }

    const hasTxClientName = columns.includes('client_name');
    let clientSelect = `'Unnamed Client' as client_name,`;
    if (hasTxClientName && parentNameCol) {
      clientSelect = `COALESCE(NULLIF(MAX(t.client_name), ''), NULLIF(MAX(p."${parentNameCol}"), ''), 'Unnamed Client') as client_name,`;
    } else if (parentNameCol) {
      clientSelect = `COALESCE(NULLIF(MAX(p."${parentNameCol}"), ''), 'Unnamed Client') as client_name,`;
    } else if (hasTxClientName) {
      clientSelect = `COALESCE(NULLIF(MAX(t.client_name), ''), 'Unnamed Client') as client_name,`;
    }

    const query = `
      SELECT 
        t."${tokenCol}" as batch_token,
        ${clientSelect}
        COUNT(t.id) as total_count,
        SUM(CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END) as completed_count
      FROM transactions t
      ${joinClause}
      WHERE t."${tokenCol}" IS NOT NULL AND t."${tokenCol}" != ''
      GROUP BY t."${tokenCol}"
    `;

    const { results } = await env.DB.prepare(query).all();

    return new Response(JSON.stringify({ batches: results || [] }), {
      headers: { 
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store, no-cache, must-revalidate'
      }
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message, batches: [] }), { 
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}