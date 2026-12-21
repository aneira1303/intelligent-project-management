/** Emails and notifications about meetings. */
const env = require('../config/env');
const { query } = require('../models');
const ics = require('../utils/ics');
const { notify } = require('./notificationService');

const at = (value, options) => new Date(value).toLocaleString('en-IN', { timeZone: env.timezone, ...options });
const TIME = { hour: 'numeric', minute: '2-digit' };
const DAY = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' };
/** For example: Mon, 21 Dec, 2026, 10:00 am to 10:15 am (Asia/Kolkata) */
function when({ start_time, end_time }) {
  const sameDay = at(start_time, DAY) === at(end_time, DAY);
  return `${at(start_time, { ...DAY, ...TIME })} to ${at(end_time, sameDay ? TIME : { ...DAY, ...TIME })} (${env.timezone})`;
}

async function rows(where, replacements) {
  const list = await query(
    `SELECT m.*, p.project_name, u.full_name AS organizer_name,
       (SELECT JSON_ARRAYAGG(JSON_OBJECT('user_id', x.user_id, 'full_name', x.full_name))
          FROM meeting_participants mp JOIN users x ON x.user_id = mp.user_id WHERE mp.meeting_id = m.meeting_id) AS participants
     FROM meetings m JOIN projects p ON p.project_id = m.project_id JOIN users u ON u.user_id = m.organizer_id
     WHERE ${where} ORDER BY m.start_time`, replacements);
  const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
  return list.map((r) => ({ ...r, participants: parse(r.participants) || [], summary: parse(r.summary) }));
}
const find = async (id) => (await rows('m.meeting_id = :id', { id }))[0];

const names = (m) => m.participants.map((p) => p.full_name).sort().join(', ');
const facts = (m) => [['Meeting', m.title], ['Project', m.project_name], ['When', when(m)], ['Where', m.location || 'Not set'], ['Organizer', m.organizer_name], ['People', names(m)]];
/** The calendar file that people can open to add the meeting. */
const invitation = (m) => ({ name: 'meeting.ics', data: Buffer.from(ics.calendar(ics.meetingEvent(m))) });
const content = (m) => ({ type: 'meeting', link: '/meetings', details: facts(m), attachment: invitation(m) });

/** What is different between two versions of a meeting, one line for each field. */
function changes(before, after) {
  const fields = [['Title', (m) => m.title], ['When', when], ['Where', (m) => m.location || 'not set'], ['Agenda', (m) => m.agenda || ''], ['People', names]];
  return fields.filter(([, read]) => read(before) !== read(after)).map(([name, read]) => (name === 'Agenda' ? 'The agenda was changed' : `${name}: ${read(before)} → ${read(after)}`));
}

/** New people get an invitation, people who stay hear what changed, and people who were removed hear that too. */
async function announce(after, before, actor, email) {
  const ids = after.participants.map((p) => p.user_id);
  const had = before ? before.participants.map((p) => p.user_id) : [];
  const options = { except: actor.user_id, email };
  await notify(ids.filter((id) => !had.includes(id)), { ...content(after), title: `Invitation: ${after.title}`, body: [`${actor.full_name} invites you to a meeting on ${when(after)}.`, after.agenda && `Agenda:\n${after.agenda}`].filter(Boolean).join('\n\n') }, options);
  if (!before) return;
  const lines = changes(before, after);
  if (lines.length) await notify(ids.filter((id) => had.includes(id)), { ...content(after), title: `Meeting changed: ${after.title}`, body: `By ${actor.full_name}\n\n${lines.join('\n')}` }, options);
  await notify(had.filter((id) => !ids.includes(id)), { type: 'meeting', title: `You no longer need to attend: ${after.title}`, body: when(before), link: '/meetings' }, options);
}

/** Notes, decisions and actions as plain text. */
function minutes(m) {
  const list = (title, items) => items?.length && `${title}:\n${items.map((i) => `- ${i}`).join('\n')}`;
  const s = m.summary;
  return s ? [`Summary:\n${s.summary}`, list('Decisions', s.decisions),
    list('Actions', s.action_items?.map((a) => `${a.task}${a.owner || a.due_date ? ` (${[a.owner, a.due_date && `due ${a.due_date}`].filter(Boolean).join(', ')})` : ''}`))].filter(Boolean).join('\n\n')
    : m.notes ? `Notes:\n${m.notes}` : '';
}

module.exports = { rows, find, when, facts, content, announce, minutes };
