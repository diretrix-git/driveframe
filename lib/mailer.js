const crypto = require("node:crypto");
const nodemailer = require("nodemailer");
const { pool, getAppSetting } = require("./db");

function escHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function stripCrlf(str) {
  return String(str || "").replace(/[\r\n]+/g, " ").trim();
}

async function getSmtpConfig() {
  const host = await getAppSetting("smtp_host", "SMTP_HOST");
  const port = Number((await getAppSetting("smtp_port", "SMTP_PORT")) || 587);
  const secureRaw = await getAppSetting("smtp_secure", "SMTP_SECURE");
  const secure = secureRaw === "true" || secureRaw === "1" || port === 465;
  const user = await getAppSetting("smtp_user", "SMTP_USER");
  const pass = await getAppSetting("smtp_pass", "SMTP_PASS");
  const from =
    (await getAppSetting("smtp_from", "SMTP_FROM")) ||
    "DriveFrame Studio <noreply@localhost>";

  return { host, port, secure, user, pass, from };
}

function wrapEmailLayout(title, bodyHtml) {
  return `<!DOCTYPE html>
<html>
<body style="margin:0;padding:28px 16px;background:#f5f5f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111827;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:32px;">
    <div style="font-weight:800;font-size:18px;margin-bottom:18px;letter-spacing:-0.02em;">${escHtml(title)}</div>
    <div style="font-size:14px;line-height:1.6;color:#334155;">${bodyHtml}</div>
  </div>
</body>
</html>`;
}

async function sendMail({ to, subject, html, text, category = "general", userId = "" }) {
  const id = `mail_${crypto.randomBytes(6).toString("hex")}`;
  const cfg = await getSmtpConfig();
  let status = "local_outbox";
  let errorMsg = "";

  const cleanTo = stripCrlf(to);
  const cleanSubject = stripCrlf(subject);
  const cleanFrom = stripCrlf(cfg.from);

  if (cfg.host) {
    try {
      const transporter = nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.secure,
        auth: cfg.user ? { user: cfg.user, pass: cfg.pass } : undefined,
      });
      await transporter.sendMail({
        from: cleanFrom,
        to: cleanTo,
        subject: cleanSubject,
        html,
        text,
      });
      status = "sent_smtp";
    } catch (err) {
      status = "smtp_failed_saved_locally";
      errorMsg = err.message || "SMTP delivery error";
    }
  }

  await pool.query(
    `INSERT INTO outbound_emails (id, user_id, to_email, subject, html_body, text_body, category, transport_status, error_msg)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [id, userId || "", cleanTo, cleanSubject, html, text || "", category, status, errorMsg]
  );

  return { id, status, error: errorMsg, smtp_configured: Boolean(cfg.host) };
}

async function sendPasswordResetEmail({ to, name, resetUrl, userId = "" }) {
  const subject = "Reset your studio password";
  const html = wrapEmailLayout(
    "Reset your password",
    `<p>Hi ${escHtml(name || "there")},</p>
     <p>Click the button below to choose a new password. This link expires in 1 hour.</p>
     <p style="margin:24px 0;">
       <a href="${escHtml(resetUrl)}" style="display:inline-block;padding:12px 20px;background:#111827;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:700;">Reset Password →</a>
     </p>
     <p style="font-size:12px;color:#64748b;">Or copy this link: ${escHtml(resetUrl)}</p>`
  );
  const text = `Hi ${name || "there"},\n\nReset your password here (valid for 1 hour):\n${resetUrl}\n`;
  return sendMail({ to, subject, html, text, category: "password_reset", userId });
}

async function sendGalleryInviteEmail({
  userId = "",
  to,
  galleryTitle,
  brandName,
  galleryUrl,
  message,
  passwordHint,
}) {
  const sender = brandName || "Your Photographer";
  const subject = `${sender} shared a photo gallery with you: ${galleryTitle}`;
  const html = wrapEmailLayout(
    galleryTitle,
    `<p><strong>${escHtml(sender)}</strong> invited you to view, favorite, and download photos from <strong>${escHtml(galleryTitle)}</strong>.</p>
     ${message ? `<blockquote style="margin:16px 0;padding:12px 16px;background:#f8fafc;border-left:3px solid #111827;border-radius:6px;">${escHtml(message)}</blockquote>` : ""}
     ${passwordHint ? `<p><strong>Gallery Password:</strong> <code style="padding:3px 8px;background:#f1f5f9;border-radius:6px;">${escHtml(passwordHint)}</code></p>` : ""}
     <p style="margin:24px 0;">
       <a href="${escHtml(galleryUrl)}" style="display:inline-block;padding:12px 22px;background:#111827;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:700;">Open Photo Gallery →</a>
     </p>`
  );
  const text = `${sender} shared "${galleryTitle}" with you.\n${message ? `\nNote: ${message}\n` : ""}${passwordHint ? `Password: ${passwordHint}\n` : ""}\nOpen gallery: ${galleryUrl}\n`;
  return sendMail({ to, subject, html, text, category: "gallery_invite", userId });
}

async function sendClientSelectionEmail({
  userId = "",
  to,
  galleryTitle,
  clientName,
  clientEmail,
  notes,
  filenames,
  editorUrl,
}) {
  const subject = `New client selection (${filenames.length} photos) — ${galleryTitle}`;
  const listHtml = filenames
    .slice(0, 40)
    .map((f) => `<li><code>${escHtml(f)}</code></li>`)
    .join("");
  const html = wrapEmailLayout(
    `Client Favorites Submitted`,
    `<p><strong>${escHtml(clientName)}</strong> (${escHtml(clientEmail)}) submitted <strong>${filenames.length}</strong> selected item(s) for <strong>${escHtml(galleryTitle)}</strong>.</p>
     ${notes ? `<p><strong>Client Notes:</strong> ${escHtml(notes)}</p>` : ""}
     <ul style="padding-left:18px;font-size:13px;">${listHtml}</ul>
     ${filenames.length > 40 ? `<p style="font-size:12px;color:#64748b;">+ ${filenames.length - 40} more in the Editor</p>` : ""}
     <p style="margin:22px 0;">
       <a href="${escHtml(editorUrl)}" style="display:inline-block;padding:11px 18px;background:#111827;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:700;">View & Export in Editor →</a>
     </p>`
  );
  const text = `${clientName} (${clientEmail}) selected ${filenames.length} photos in "${galleryTitle}".\n${notes ? `Notes: ${notes}\n` : ""}\nFiles:\n${filenames.join(", ")}\n`;
  return sendMail({ to, subject, html, text, category: "client_selection", userId });
}

module.exports = {
  escHtml,
  stripCrlf,
  getSmtpConfig,
  sendMail,
  sendPasswordResetEmail,
  sendGalleryInviteEmail,
  sendClientSelectionEmail,
};
