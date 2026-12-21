/**
 * Email. Every message is saved in email_queue first, then sent at once in the background.
 * If sending fails, it is tried again after 2, 4, 8 and 16 minutes, so a short outage loses nothing.
 */
const axios = require('axios');
const nodemailer = require('nodemailer');
const { Op } = require('sequelize');
const env = require('../config/env');
const { Email } = require('../models');

const MAX_ATTEMPTS = 5;
const CATEGORIES = {
  task: 'Tasks given to you, and tasks that can start', activity: 'Activity on your tasks: status, dates, priority, people, files and subtasks', review: 'Reviews and approvals of tasks', mention: 'When someone mentions you',
  comment: 'Comments and replies', deadline: 'Deadlines and overdue tasks', meeting: 'Meetings and reminders', project: 'Project changes',
  approval: 'Project, budget and change approvals', time: 'Timesheets and leave', announcement: 'Announcements', automation: 'Messages from automation rules',
};
const preferences = (user) => Object.fromEntries(Object.keys(CATEGORIES).map((c) => [c, (user.email_preferences || {})[c] ?? true]));
const accepts = (user) => user.email_notifications && user.email_verified;
const wants = (user, category) => accepts(user) && preferences(user)[category] !== false;

const smtp = env.mail.host && nodemailer.createTransport({
  host: env.mail.host, port: env.mail.port, secure: env.mail.port === 465, connectionTimeout: 15000, socketTimeout: 20000,
  auth: env.mail.user ? { user: env.mail.user, pass: env.mail.password } : undefined,
});
const sender = () => {
  const match = env.mail.from.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  return match ? { name: match[1].replace(/^"|"$/g, ''), email: match[2] } : { email: env.mail.from };
};

const outbox = []; // Filled in tests only.
const transports = {
  async test(mail) {
    if (transports.failNext) { transports.failNext -= 1; throw new Error('Test failure'); }
    outbox.push(mail);
  },
  async brevo(mail) {
    try {
      await axios.post(env.mail.brevoUrl, {
        sender: sender(), to: [{ email: mail.to }], subject: mail.subject, htmlContent: mail.html, textContent: mail.text,
        ...(mail.attachment ? { attachment: [{ name: mail.attachment.name, content: mail.attachment.data.toString('base64') }] } : {}),
      }, { headers: { 'api-key': env.mail.brevoKey }, timeout: 20000 });
    } catch (error) {
      throw new Error(error.response ? `Brevo ${error.response.status}: ${error.response.data?.message || 'refused'}` : error.message);
    }
  },
  smtp: (mail) => smtp.sendMail({
    from: env.mail.from, to: mail.to, subject: mail.subject, text: mail.text, html: mail.html,
    attachments: mail.attachment ? [{ filename: mail.attachment.name, content: mail.attachment.data }] : [],
  }),
  async print(mail) { console.log(`\n[email not sent: no email provider is set up]\nTo: ${mail.to}\nSubject: ${mail.subject}\n\n${mail.text}\n`); },
};
/** Addresses that can never receive mail, such as the demo accounts. Sending to them only brings error mails back to the sender. */
const noMailbox = (address) => /@((.+\.)?example\.(com|org|net)|.+\.(test|example|invalid|localhost))$/i.test(address);
const skips = (way, address) => noMailbox(address) && (way === 'smtp' || (way === 'brevo' && !process.env.BREVO_API_URL));
const provider = () => (env.isTest ? 'test' : env.mail.brevoKey ? 'brevo' : smtp ? 'smtp' : 'print');

const escape = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const paragraphs = (text) => String(text).split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px">${escape(p).replace(/\n/g, '<br>')}</p>`).join('');

/** Builds the plain and the HTML version of one message. All text is escaped, because users write it. */
function render({ name, title, body, code, link, linkLabel = 'Open', footer, details }) {
  const url = link && (link.startsWith('http') ? link : env.frontendUrls[0] + link);
  const text = [`Hello ${name},`, title, body, details && details.map(([label, value]) => `${label}: ${value}`).join('\n'), code && `Code: ${code}`, url && `${linkLabel}: ${url}`, footer].filter(Boolean).join('\n\n');
  const html = `<!doctype html><html lang="en"><body style="margin:0;background:#f3f1ec;font-family:Arial,Helvetica,sans-serif;color:#14162b;font-size:16px;line-height:1.5">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #dedad0;border-radius:8px">
<tr><td style="background:#2340e8;color:#ffffff;padding:14px 24px;border-radius:8px 8px 0 0;font-weight:bold">IPM Platform</td></tr>
<tr><td style="padding:24px"><p style="margin:0 0 14px">Hello ${escape(name)},</p><h1 style="font-size:20px;margin:0 0 14px">${escape(title)}</h1>${body ? paragraphs(body) : ''}
${details ? `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;background:#f3f1ec;border-radius:8px;margin:4px 0 18px">${details.map(([label, value]) => `<tr><td style="padding:7px 14px;color:#5b5d70;width:110px;vertical-align:top">${escape(label)}</td><td style="padding:7px 14px 7px 0">${escape(value)}</td></tr>`).join('')}</table>` : ''}
${code ? `<p style="font-size:30px;letter-spacing:6px;font-weight:bold;margin:8px 0 18px">${escape(code)}</p>` : ''}
${url ? `<p style="margin:18px 0"><a href="${escape(url)}" style="background:#2340e8;color:#ffffff;text-decoration:none;padding:11px 18px;border-radius:6px;display:inline-block">${escape(linkLabel)}</a></p>` : ''}
${footer ? `<p style="margin:18px 0 0;color:#5b5d70;font-size:14px">${escape(footer)}</p>` : ''}</td></tr></table></td></tr></table></body></html>`;
  return { text, html };
}

/** Claims one message and tries to send it. Two servers can never send the same message. */
async function deliver(emailId) {
  const now = new Date();
  const [claimed] = await Email.update({ status: 'Sending', next_attempt_at: new Date(+now + 5 * 60000) }, { where: {
    email_id: emailId, status: ['Queued', 'Sending'], next_attempt_at: { [Op.lte]: now } } });
  if (!claimed) return;
  const email = await Email.findByPk(emailId);
  const clear = { text_body: null, html_body: null, attachment_data: null };
  if (email.expires_at && email.expires_at < now) { await email.update({ status: 'Expired', ...clear }); return; }
  const attempts = email.attempts + 1;
  try {
    const way = provider();
    if (module.exports.skips(way, email.to_email)) {
      await email.update({ status: 'Failed', attempts, last_error: 'Not sent: this is a demo address without a mailbox. Change it under Users, Edit.' });
      return;
    }
    await transports[way]({
      to: email.to_email, subject: email.subject, text: email.text_body, html: email.html_body,
      attachment: email.attachment_data ? { name: email.attachment_name, data: email.attachment_data } : null,
    });
    await email.update({ status: way === 'print' ? 'Printed' : 'Sent', attempts, sent_at: new Date(), last_error: null, ...clear });
  } catch (error) {
    const final = attempts >= MAX_ATTEMPTS;
    await email.update({ status: final ? 'Failed' : 'Queued', attempts, last_error: error.message.slice(0, 500), next_attempt_at: new Date(Date.now() + 2 ** attempts * 60000) });
    if (!env.isTest) console.error(`Email ${emailId} failed (attempt ${attempts}): ${error.message}`);
  }
}

const background = new Set();
/** Waits until everything that was just queued is handled. Used by tests and at shutdown. */
const settle = async () => { while (background.size) await Promise.all(background); };

/** Saves an email and starts sending it without making the caller wait. */
async function sendMail({ user, to, category, subject, attachment, expiresAt = null, ...content }) {
  const { text, html } = render({ name: user?.full_name || 'there', title: subject, ...content });
  const now = new Date();
  const email = await Email.create({
    user_id: user?.user_id || null, to_email: to || user.email, category, subject: subject.replace(/[\r\n]+/g, ' ').slice(0, 255), text_body: text, html_body: html,
    attachment_name: attachment?.name || null, attachment_data: attachment?.data || null, status: 'Queued', attempts: 0, next_attempt_at: new Date(+now - 1000), expires_at: expiresAt, created_at: now,
  });
  const job = deliver(email.email_id).catch((error) => console.error('Email queue:', error.message)).finally(() => background.delete(job));
  background.add(job);
  return email.email_id;
}

/** Sends what is waiting. Runs every minute, and covers retries and messages left by a restart. */
async function processQueue() {
  const due = await Email.findAll({ where: { status: ['Queued', 'Sending'], next_attempt_at: { [Op.lte]: new Date() } }, attributes: ['email_id'], order: ['email_id'], limit: 50 });
  for (const { email_id } of due) await deliver(email_id);
  return due.length;
}

const FOOTER = 'You can choose which emails you get on your Profile page.';
async function emailNotification(user, { type, title, body, link, details, attachment, always = false }) {
  if (!always && !wants(user, type)) return null;
  const linkLabel = link?.startsWith('/tasks?open=') ? 'Open the task' : link === '/meetings' ? 'Open meetings' : 'Open';
  return sendMail({ user, category: type, subject: title, body, link, details, attachment, linkLabel, footer: FOOTER });
}
/** Security messages always go out, whatever the person has switched off. */
const securityMail = (user, content) => sendMail({ user, category: 'security', ...content });

module.exports = { CATEGORIES, preferences, provider, sendMail, securityMail, emailNotification, processQueue, deliver, settle, render, outbox, transports, skips, noMailbox, accepts };
