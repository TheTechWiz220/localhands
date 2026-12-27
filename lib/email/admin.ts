/**
 * Admin email alerts (Resend).
 * Set RESEND_API_KEY + ADMIN_NOTIFY_EMAIL (or ADMIN_EMAIL) in Vercel env.
 * Optional: RESEND_FROM e.g. "LocalHands <onboarding@resend.dev>" or your domain.
 */

export type AdminEmailPayload = {
  subject: string;
  text: string;
  html?: string;
};

export async function sendAdminEmail(
  payload: AdminEmailPayload
): Promise<{ ok: boolean; error?: string }> {
  const apiKey = process.env.RESEND_API_KEY || "";
  const to =
    process.env.ADMIN_NOTIFY_EMAIL ||
    process.env.ADMIN_EMAIL ||
    "thetechwiz220@gmail.com";
  const from =
    process.env.RESEND_FROM || "LocalHands <onboarding@resend.dev>";

  if (!apiKey) {
    console.warn("[email] RESEND_API_KEY not set — skipping admin email");
    return { ok: false, error: "resend_missing" };
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject: payload.subject,
        text: payload.text,
        html: payload.html || undefined,
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      console.error("[email] Resend error", res.status, body);
      return { ok: false, error: `resend_${res.status}` };
    }
    return { ok: true };
  } catch (e) {
    console.error("[email] send failed", e);
    return {
      ok: false,
      error: e instanceof Error ? e.message : "send_failed",
    };
  }
}
