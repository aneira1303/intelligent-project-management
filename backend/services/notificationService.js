const { Notification, User, Email } = require('../models');
const sockets = require('../sockets');
const mail = require('./mailService');

/**
 * Saves a notification for each person, shows it at once, and emails it to those who want that kind by email.
 * "details" are [label, value] pairs shown only in the email.
 * Pass "except" to leave out the person who caused it, and "email: false" to show it in the app only.
 */
async function notify(userIds, { type, title, body = null, link = null, details = null, attachment = null }, { except, email = true } = {}) {
  const ids = [...new Set(userIds)].filter((id) => id && id !== except);
  if (!ids.length) return;
  const users = await User.findAll({ where: { user_id: ids, is_active: true } });
  await Promise.all(users.map(async (user) => {
    const saved = await Notification.create({
      user_id: user.user_id, type, title: title.slice(0, 200), body: body?.slice(0, 500), link: link?.slice(0, 255),
    });
    sockets.toUser(user.user_id, 'notification', saved.toJSON());
    if (email) await mail.emailNotification(user, { type, title, body, link, details, attachment });
  }));
}

const SEND_WAIT = 12000;
/** Sends a message that a person wrote to colleagues, and reports for each of them whether it went out. */
async function emailPeople(userIds, content) {
  const users = await User.findAll({ where: { user_id: [...new Set(userIds)], is_active: true }, order: ['full_name'] });
  const results = await Promise.all(users.map(async (user) => ({ user, id: mail.accepts(user) ? await mail.emailNotification(user, { ...content, always: true }) : null })));
  await Promise.race([mail.settle(), new Promise((done) => { setTimeout(done, SEND_WAIT).unref(); })]);
  await notify(users.map((u) => u.user_id), content, { email: false });
  return Promise.all(results.map(async ({ user, id }) => {
    const row = id && await Email.findByPk(id);
    const status = !id ? 'Off' : row.status;
    const reason = { Off: user.email_verified ? 'Has switched emails off' : 'Has not confirmed the email address', Queued: 'Not sent yet. It is tried again soon', Sending: 'Still sending', Printed: 'Email is not set up, so it was printed in the backend terminal' }[status];
    return { user_id: user.user_id, full_name: user.full_name, sent: status === 'Sent', status, reason: status === 'Failed' ? row.last_error : reason || null };
  }));
}

/** People from the list whose full name follows an @ in the text. */
const mentioned = (text, people) => {
  const lower = text.toLowerCase();
  return people.filter((p) => lower.includes(`@${p.full_name.toLowerCase()}`)).map((p) => p.user_id);
};

module.exports = { notify, mentioned, emailPeople };
