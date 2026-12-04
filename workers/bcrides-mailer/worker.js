// bcrides-mailer: sends BC Rides form leads through Cloudflare Email Sending.
// Deployed as the Worker "bcrides-mailer" (workers.dev disabled, no routes) with binding:
//   send_email EMAIL — allowed sender leads@bcrides.com, allowed destination info@bcrides.com
// Reached only through the service binding MAILER on the bcrides-site Pages project.
// Body: { subject, html, text, replyTo?, attachments?: [{ filename, type, base64 }] }
// This file is a copy for reference; it is not deployed by the Pages build.
function b64ToBuf(b64) {
  const bin = atob(b64); const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u.buffer;
}
export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return new Response('method', { status: 405 });
    let m; try { m = await request.json(); } catch { return Response.json({ error: 'bad_json' }, { status: 400 }); }
    const attachments = Array.isArray(m.attachments) ? m.attachments.slice(0, 6).map((a, i) => ({
      filename: String(a.filename || ('photo-' + (i + 1) + '.jpg')).slice(0, 80),
      type: /^image\/(jpeg|png|webp)$/.test(a.type) ? a.type : 'image/jpeg',
      disposition: 'attachment',
      content: b64ToBuf(String(a.base64 || '')),
    })) : [];
    try {
      const r = await env.EMAIL.send({
        from: { email: 'leads@bcrides.com', name: 'BC Rides' },
        to: 'info@bcrides.com',
        subject: String(m.subject || 'BC Rides lead').slice(0, 200),
        html: String(m.html || ''),
        text: String(m.text || ''),
        ...(m.replyTo ? { replyTo: String(m.replyTo) } : {}),
        ...(attachments.length ? { attachments } : {}),
      });
      return Response.json({ ok: true, id: r.messageId });
    } catch (e) {
      return Response.json({ error: 'send_failed', code: e.code || null, message: String(e.message || e) }, { status: 502 });
    }
  },
};
