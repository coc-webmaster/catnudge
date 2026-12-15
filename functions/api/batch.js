function detectTokenColumn(columns, fks) {
  const batchFk = fks.find(fk => (fk.table || '').toLowerCase().includes('batch'));
  if (batchFk && columns.includes(batchFk.from)) return batchFk.from;
  if (columns.includes('batch_token')) return 'batch_token';
  if (columns.includes('token')) return 'token';
  if (columns.includes('batch_id')) return 'batch_id';
  if (columns.includes('magic_token')) return 'magic_token';
  if (fks.length > 0 && columns.includes(fks[0].from)) return fks[0].from;
  return 'batch_token';
}

async function ensureParentRecord(db, tableName, targetCol, targetValue, magicToken, clientName, depth = 0) {
  if (depth > 4) return targetValue;

  const info = await db.prepare(`PRAGMA table_info("${tableName}")`).all();
  const cols = info.results || [];
  if (cols.length === 0) return targetValue;

  const resolvedTargetCol = targetCol || cols.find(c => c.pk === 1)?.name || cols[0].name;
  const targetColMeta = cols.find(c => c.name === resolvedTargetCol);
  const isIntPk = targetColMeta && targetColMeta.pk === 1 && (targetColMeta.type || '').toUpperCase().includes('INT');

  // Return immediately if parent row already exists
  if (!isIntPk && targetValue !== undefined && targetValue !== null) {
    const existing = await db.prepare(
      `SELECT "${resolvedTargetCol}" as val FROM "${tableName}" WHERE "${resolvedTargetCol}" = ? LIMIT 1`
    ).bind(targetValue).first();
    if (existing) return existing.val;
  }

  // Recursively satisfy any ancestor foreign keys on this parent table first
  const fkRes = await db.prepare(`PRAGMA foreign_key_list("${tableName}")`).all();
  const fks = fkRes.results || [];
  const fkValues = {};

  for (const fk of fks) {
    const fromLower = (fk.from || '').toLowerCase();
    const ancestorVal = (fromLower.includes('user') || fromLower.includes('bookkeeper'))
      ? 'default_bookkeeper'
      : `${fk.table}_${magicToken}`;
    fkValues[fk.from] = await ensureParentRecord(
      db,
      fk.table,
      fk.to,
      ancestorVal,
      magicToken,
      clientName,
      depth + 1
    );
  }

  const row = {};
  for (const col of cols) {
    const cName = col.name;
    const lower = cName.toLowerCase();

    if (cName === resolvedTargetCol) {
      if (!isIntPk) row[cName] = targetValue;
      continue;
    }

    if (fkValues[cName] !== undefined) {
      row[cName] = fkValues[cName];
      continue;
    }

    if (['client_name', 'company_name', 'name', 'title'].includes(lower)) {
      row[cName] = clientName || 'New Client';
    } else if (['token', 'magic_token', 'batch_token', 'share_token'].includes(lower)) {
      row[cName] = magicToken;
    } else if (col.pk === 1) {
      const isColIntPk = (col.type || '').toUpperCase().includes('INT');
      if (!isColIntPk) row[cName] = magicToken;
    } else if (col.notnull === 1 && col.dflt_value === null) {
      const colType = (col.type || '').toUpperCase();
      if (lower === 'status') row[cName] = 'pending';
      else if (lower === 'email') row[cName] = `client_${magicToken}@catnudge.local`;
      else if (lower.includes('date') || lower.includes('_at')) row[cName] = new Date().toISOString();
      else if (colType.includes('INT') || colType.includes('REAL') || colType.includes('NUM')) row[cName] = 0;
      else row[cName] = '';
    }
  }

  const keys = Object.keys(row);
  if (keys.length === 0) {
    const res = await db.prepare(`INSERT INTO "${tableName}" DEFAULT VALUES`).run();
    return res.meta?.last_row_id ?? targetValue;
  }

  const quotedCols = keys.map(k => `"${k}"`).join(', ');
  const placeholders = keys.map(() => '?').join(', ');
  const res = await db.prepare(
    `INSERT INTO "${tableName}" (${quotedCols}) VALUES (${placeholders})`
  ).bind(...Object.values(row)).run();

  return isIntPk ? res.meta?.last_row_id : (row[resolvedTargetCol] ?? targetValue);
}

export async function onRequest(context) {
  const { request, env } = context;

  // GET /api/batch?token=...
  if (request.method === 'GET') {
    const url = new URL(request.url);
    const token = url.searchParams.get('token');
    if (!token) {
      return new Response(JSON.stringify({ error: 'Missing token' }), { 
        status: 400, 
        headers: { 'Content-Type': 'application/json' } 
      });
    }

    try {
      const info = await env.DB.prepare("PRAGMA table_info(transactions)").all();
      const fkInfo = await env.DB.prepare("PRAGMA foreign_key_list(transactions)").all();
      const columns = (info.results || []).map(c => c.name);
      const fks = fkInfo.results || [];

      const tokenCol = detectTokenColumn(columns, fks);

      const selectCols = [
        'id',
        'date',
        'vendor',
        'amount',
        columns.includes('suggested_category') ? 'suggested_category' : "'Uncategorized' as suggested_category",
        columns.includes('selected_category') ? 'selected_category' : (columns.includes('category') ? 'category as selected_category' : 'NULL as selected_category'),
        columns.includes('client_note') ? 'client_note' : (columns.includes('note') ? 'note as client_note' : "'' as client_note"),
        columns.includes('receipt_url') ? 'receipt_url' : 'NULL as receipt_url',
        columns.includes('status') ? 'status' : "'pending' as status",
        columns.includes('client_name') ? 'client_name' : "NULL as client_name",
        `"${tokenCol}" as batch_token`
      ];

      const { results } = await env.DB.prepare(`
        SELECT ${selectCols.join(', ')}
        FROM transactions
        WHERE "${tokenCol}" = ?
      `).bind(token).all();

      let clientName = results?.[0]?.client_name || '';

      // Pull company name from parent batches table if not stored on transactions
      if (!clientName) {
        const batchFk = fks.find(fk => fk.from === tokenCol) || fks.find(fk => (fk.table || '').toLowerCase().includes('batch'));
        if (batchFk) {
          const pInfo = await env.DB.prepare(`PRAGMA table_info("${batchFk.table}")`).all();
          const pCols = pInfo.results || [];
          const toCol = batchFk.to || pCols.find(c => c.pk === 1)?.name || 'id';
          const nameCol = pCols.map(c => c.name).find(n => ['client_name', 'company_name', 'name', 'title'].includes(n.toLowerCase()));
          if (nameCol) {
            const parentRow = await env.DB.prepare(
              `SELECT "${nameCol}" as client_name FROM "${batchFk.table}" WHERE "${toCol}" = ? LIMIT 1`
            ).bind(token).first();
            if (parentRow?.client_name) clientName = parentRow.client_name;
          }
        }
      }

      return new Response(JSON.stringify({ 
        transactions: results || [], 
        client_name: clientName || 'Client Batch' 
      }), {
        headers: { 
          'Content-Type': 'application/json', 
          'Cache-Control': 'no-store, no-cache, must-revalidate' 
        }
      });
    } catch (err) {
      return new Response(JSON.stringify({ error: err.message }), { 
        status: 500, 
        headers: { 'Content-Type': 'application/json' } 
      });
    }
  }

  // POST /api/batch
  if (request.method === 'POST') {
    try {
      const { client_name, transactions } = await request.json();
      if (!transactions || !Array.isArray(transactions) || transactions.length === 0) {
        return new Response(JSON.stringify({ error: 'No transactions provided' }), { status: 400 });
      }

      const magicToken = 'm_' + Math.random().toString(36).substring(2, 10);
      const info = await env.DB.prepare("PRAGMA table_info(transactions)").all();
      const fkInfo = await env.DB.prepare("PRAGMA foreign_key_list(transactions)").all();
      const colMeta = info.results || [];
      const columns = colMeta.map(c => c.name);
      const fks = fkInfo.results || [];

      const tokenCol = detectTokenColumn(columns, fks);

      // 1. Satisfy all foreign key parent records first
      const fkValues = {};
      for (const fk of fks) {
        const isBatchLink = fk.from === tokenCol || (fk.table || '').toLowerCase().includes('batch');
        const fromLower = (fk.from || '').toLowerCase();
        const desiredVal = isBatchLink
          ? magicToken
          : ((fromLower.includes('user') || fromLower.includes('bookkeeper')) ? 'default_bookkeeper' : `${fk.table}_${magicToken}`);

        fkValues[fk.from] = await ensureParentRecord(
          env.DB,
          fk.table,
          fk.to,
          desiredVal,
          magicToken,
          client_name || 'New Client'
        );
      }

      const finalBatchKey = fkValues[tokenCol] ?? magicToken;

      // 2. Build transaction INSERT statements
      const statements = transactions.map(t => {
        const rowData = {};
        if (columns.includes('id')) rowData.id = t.id;
        if (columns.includes(tokenCol)) rowData[tokenCol] = finalBatchKey;

        for (const [fkCol, fkVal] of Object.entries(fkValues)) {
          if (columns.includes(fkCol)) rowData[fkCol] = fkVal;
        }

        if (columns.includes('client_name')) rowData.client_name = client_name || 'New Client';
        if (columns.includes('date')) rowData.date = t.date;
        if (columns.includes('vendor')) rowData.vendor = t.vendor;
        if (columns.includes('amount')) rowData.amount = t.amount;
        if (columns.includes('suggested_category')) rowData.suggested_category = t.suggested_category || 'Uncategorized';

        if (columns.includes('selected_category')) rowData.selected_category = t.selected_category || null;
        else if (columns.includes('category')) rowData.category = t.selected_category || null;

        if (columns.includes('client_note')) rowData.client_note = t.client_note || '';
        else if (columns.includes('note')) rowData.note = t.client_note || '';

        if (columns.includes('receipt_url')) rowData.receipt_url = t.receipt_url || null;
        if (columns.includes('status')) rowData.status = t.status || 'pending';

        // Fill any remaining NOT NULL columns without defaults
        for (const col of colMeta) {
          if (rowData[col.name] === undefined && col.notnull === 1 && col.dflt_value === null && col.pk !== 1) {
            const cType = (col.type || '').toUpperCase();
            rowData[col.name] = (cType.includes('INT') || cType.includes('REAL') || cType.includes('NUM')) ? 0 : '';
          }
        }

        const colKeys = Object.keys(rowData);
        const quotedCols = colKeys.map(k => `"${k}"`).join(', ');
        const placeholders = colKeys.map(() => '?').join(', ');
        return env.DB.prepare(
          `INSERT INTO transactions (${quotedCols}) VALUES (${placeholders})`
        ).bind(...Object.values(rowData));
      });

      // Execute inserts in fast atomic batches of 50
      for (let i = 0; i < statements.length; i += 50) {
        await env.DB.batch(statements.slice(i, i + 50));
      }

      return new Response(JSON.stringify({ 
        magicToken: String(finalBatchKey), 
        client_name 
      }), {
        headers: { 'Content-Type': 'application/json' }
      });
    } catch (err) {
      return new Response(JSON.stringify({ error: err.message }), { 
        status: 500, 
        headers: { 'Content-Type': 'application/json' } 
      });
    }
  }

  return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405 });
}