// bcrides-mailer: sends BC Rides form leads through Cloudflare Email Sending.
// Deployed as the Worker "bcrides-mailer" (workers.dev disabled, no routes) with binding:
//   send_email EMAIL — allowed sender leads@bcrides.com, allowed destination info@bcrides.com
// Reached only through the service binding MAILER on the bcrides-site Pages project.
// This file is a copy for reference; it is not deployed by the Pages build.
export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return new Response('method', { status: 405 });
    let m; try { m = await request.json(); } catch { return Response.json({ error: 'bad_json' }, { status: 400 }); }
    try {
      const r = await env.EMAIL.send({
        from: { email: 'leads@bcrides.com', name: 'BC Rides' },
        to: 'info@bcrides.com',
        subject: String(m.subject || 'BC Rides lead').slice(0, 200),
        html: String(m.html || ''),
        text: String(m.text || ''),
        ...(m.replyTo ? { replyTo: String(m.replyTo) } : {}),
      });
      return Response.json({ ok: true, id: r.messageId });
    } catch (e) {
      return Response.json({ error: 'send_failed', code: e.code || null, message: String(e.message || e) }, { status: 502 });
    }
  },
};
