export async function onRequest(context) {
  const { request, env } = context;

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      },
    });
  }

  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405 });
  }

  try {
    const { transaction_id, selected_category, client_note } = await request.json();
    if (!transaction_id) {
      return new Response(JSON.stringify({ error: 'Missing transaction_id' }), { status: 400 });
    }

    const info = await env.DB.prepare("PRAGMA table_info(transactions)").all();
    const columns = (info.results || []).map(c => c.name);

    const catCol = columns.includes('selected_category') ? 'selected_category' : 'category';
    const noteCol = columns.includes('client_note') ? 'client_note' : 'note';

    // Replace the UPDATE block in functions/api/save.js with:
    const newStatus = (selected_category && selected_category.trim() !== '') ? 'completed' : 'pending';

    await env.DB.prepare(`
      UPDATE transactions 
      SET ${catCol} = ?, ${noteCol} = ?, status = ? 
      WHERE id = ?
    `).bind(selected_category || null, client_note || '', newStatus, transaction_id).run();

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