// Cloudflare Email Worker AKSPEN RUSA: email masuk diteruskan ke
// inbox panel admin lewat webhook, lalu tetap diteruskan ke Gmail
// admin bila FORWARD_TO diisi.
//
// Pasang: Cloudflare Dashboard -> Email Routing -> Routing rules
// -> alamat admin -> action "Send to a Worker" -> worker ini.
// Worker secrets/vars:
//   WEBHOOK_URL    https://akspenrusa.my.id/api/v1/webhooks/akspen-email
//   WEBHOOK_SECRET sama dengan AKSPEN_EMAIL_WEBHOOK_SECRET backend
//   FORWARD_TO     (opsional) Gmail admin, harus destination terverifikasi

export default {
  async email(message, env) {
    const raw = await new Response(message.raw).text();
    const subject = message.headers.get("subject") || "(tanpa subjek)";
    // Isi teks sederhana: ambil bagian setelah header kosong.
    // Untuk email multipart kompleks, panel menampilkan raw text ini.
    const splitAt = raw.indexOf("\r\n\r\n");
    const text = splitAt >= 0 ? raw.slice(splitAt + 4) : raw;

    const res = await fetch(env.WEBHOOK_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Akspen-Webhook-Secret": env.WEBHOOK_SECRET,
      },
      body: JSON.stringify({
        from: message.from,
        to: message.to,
        subject,
        text: text.slice(0, 900000),
        message_id: message.headers.get("message-id") || "",
      }),
    });
    if (!res.ok) {
      message.setReject("Inbox admin sementara tidak menerima email.");
      return;
    }
    if (env.FORWARD_TO) {
      await message.forward(env.FORWARD_TO);
    }
  },
};
