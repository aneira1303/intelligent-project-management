/** Tests for version 2: email, password reset, account security and features 63 to 102. */
const crypto = require('crypto');
const request = require('supertest');
const axios = require('axios');
const app = require('../app');
const setup = require('../utils/setupDatabase');
const { sequelize, query, User, Task, Email, Notification, Project, TimeLog, Automation, Webhook, LeaveRequest, ReportSchedule, ApiToken } = require('../models');
const mail = require('../services/mailService');
const events = require('../services/eventService');
const planning = require('../services/planningService');
const jobs = require('../services/jobs');
const security = require('../utils/security');
const { parseCsv, toCsv } = require('../utils/csv');
const metrics = require('../services/metricsService');
const { weekStart } = require('../services/timeService');
const { today, addDays } = require('../utils/dates');

const PASSWORD = 'Password@123';
const tokens = {};
const email = (name) => `${name}@example.com`;
const post = (url, data) => request(app).post(`/api${url}`).send(data);
const login = async (name, password = PASSWORD, agent = 'Test browser') => request(app).post('/api/auth/login').set('User-Agent', agent).send({ email: email(name), password });
const as = (name) => Object.fromEntries(['get', 'post', 'put', 'patch', 'delete'].map((method) =>
  [method, (url, data) => { const call = request(app)[method](`/api${url}`).set('Authorization', `Bearer ${tokens[name]}`); return data ? call.send(data) : call; }]));
const taskOf = (title) => Task.findOne({ where: { task_title: title } });
const idOf = async (title) => (await taskOf(title)).task_id;
const mailTo = async (name, subject) => { await mail.settle(); return mail.outbox.filter((m) => m.to === email(name) && (!subject || m.subject.includes(subject))); };
const last = async (name, subject) => (await mailTo(name, subject)).at(-1);
/** Checks again every 50 ms until the condition holds, for at most 20 seconds. */
async function waitFor(check, limit = 20000) {
  const end = Date.now() + limit;
  while (!await check()) {
    if (Date.now() > end) throw new Error('Waited too long.');
    await new Promise((r) => { setTimeout(r, 50); });
  }
}

beforeAll(async () => {
  await setup({ reset: true });
  for (const name of ['admin', 'arjun', 'kavita', 'priya', 'imran', 'rahul', 'ananya', 'vikram', 'client', 'clinic']) tokens[name] = (await login(name)).body.access_token;
});
afterAll(async () => { await mail.settle(); await sequelize.close(); });

describe('password reset', () => {
  // Waits for the new email itself, so a slow database (such as TiDB Cloud far away) cannot hand back an older code.
  const ask = async () => {
    await User.update({ reset_sent_at: null }, { where: { email: email('rohan') } });
    const before = (await mailTo('rohan', 'Reset your password')).length;
    await post('/auth/forgot-password', { email: email('rohan') });
    await waitFor(async () => (await mailTo('rohan', 'Reset your password')).length > before);
    return last('rohan', 'Reset your password');
  };
  const codeIn = (message) => message.text.match(/Code: (\d{6})/)[1];
  const linkIn = (message) => message.text.match(/token=([0-9a-f]{64})/)[1];

  test('the answer is the same for unknown addresses', async () => {
    const known = await post('/auth/forgot-password', { email: email('rohan') });
    const unknown = await post('/auth/forgot-password', { email: 'nobody@example.com' });
    expect(known.body).toEqual(unknown.body);
    await mail.settle();
    expect(mail.outbox.some((m) => m.to === 'nobody@example.com')).toBe(false);
  });
  test('the emailed code works once, signs out every device and sends a confirmation', async () => {
    const session = (await login('rohan')).body.access_token;
    const code = codeIn(await ask());
    expect((await post('/auth/reset-password', { email: email('rohan'), code, password: 'short' })).status).toBe(422);
    expect((await post('/auth/reset-password', { email: email('rohan'), code, password: 'NewPass123' })).status).toBe(200);
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${session}`)).status).toBe(401);
    expect((await login('rohan')).status).toBe(401);
    expect((await login('rohan', 'NewPass123')).status).toBe(200);
    expect((await post('/auth/reset-password', { email: email('rohan'), code, password: 'Other1234' })).status).toBe(400);
    expect(await last('rohan', 'Your password was changed')).toBeTruthy();
  });
  test('the link works too, and using it cancels the code', async () => {
    const message = await ask();
    expect((await post('/auth/reset-password', { token: linkIn(message), password: PASSWORD })).status).toBe(200);
    expect((await post('/auth/reset-password', { email: email('rohan'), code: codeIn(message), password: 'Other1234' })).status).toBe(400);
  });
  test('five wrong codes block the right one', async () => {
    const code = codeIn(await ask());
    const wrong = code === '000000' ? '111111' : '000000';
    const tries = await Promise.all(Array.from({ length: 8 }, () => post('/auth/reset-password', { email: email('rohan'), code: wrong, password: 'Other1234' })));
    expect(tries.every((t) => t.status === 400)).toBe(true);
    expect((await post('/auth/reset-password', { email: email('rohan'), code, password: 'Other1234' })).status).toBe(400);
    expect((await User.findOne({ where: { email: email('rohan') } })).reset_attempts).toBe(5);
  });
  test('old codes expire, and repeated requests send one email', async () => {
    const code = codeIn(await ask());
    await User.update({ reset_token_expires: new Date(Date.now() - 1000) }, { where: { email: email('rohan') } });
    expect((await post('/auth/reset-password', { email: email('rohan'), code, password: 'Other1234' })).status).toBe(400);
    const before = (await mailTo('rohan', 'Reset')).length;
    await post('/auth/forgot-password', { email: email('rohan') });
    await new Promise((r) => { setTimeout(r, 120); });
    expect((await mailTo('rohan', 'Reset')).length).toBe(before);
  });
  test('an administrator can send a reset email, others cannot', async () => {
    expect((await as('admin').post('/users/12/send-reset')).status).toBe(200);
    expect((await as('arjun').post('/users/12/send-reset')).status).toBe(403);
  });
});

describe('email', () => {
  test('codes are removed from the database after sending', async () => {
    await mail.settle();
    const rows = await Email.findAll({ where: { status: 'Sent' } });
    expect(rows.length).toBeGreaterThan(3);
    expect(rows.every((r) => r.text_body === null && r.html_body === null)).toBe(true);
  });
  test('a new task is emailed at once, and text from users is escaped', async () => {
    await as('kavita').post('/tasks', { project_id: 2, task_title: '<img src=x> & more', assignee_ids: [6] });
    const message = await last('rahul', 'You have a new task');
    expect(message.html).toContain('&lt;img src=x&gt; &amp; more');
    expect(message.html).not.toContain('<img');
    expect(message.text).toMatch(/\/tasks\?open=\d+/);
  });
  test('people choose what they get, but security emails always arrive', async () => {
    expect((await as('rahul').put('/account/emails', { categories: { task: false } })).status).toBe(204);
    const before = (await mailTo('rahul', 'new task')).length;
    await as('kavita').post('/tasks', { project_id: 2, task_title: 'Quiet task', assignee_ids: [6] });
    expect((await mailTo('rahul', 'new task')).length).toBe(before);
    expect((await as('rahul').get('/account/emails')).body.categories).toMatchObject({ task: false, meeting: true, comment: true, activity: true });
    await as('rahul').put('/account/emails', { email_notifications: false });
    await login('rahul', PASSWORD, 'Other browser');
    expect(await last('rahul', 'New login')).toBeTruthy();
    await as('rahul').put('/account/emails', { email_notifications: true, categories: { task: true } });
  });
  test('a failed email is tried again, and gives up after five tries', async () => {
    const user = await User.findByPk(6);
    mail.transports.failNext = 1;
    const id = await mail.sendMail({ user, category: 'task', subject: 'Retry me' });
    await mail.settle();
    let row = await Email.findByPk(id);
    expect(row).toMatchObject({ status: 'Queued', attempts: 1, last_error: 'Test failure' });
    expect(await mail.processQueue()).toBe(0); // Not due yet
    await row.update({ next_attempt_at: new Date(Date.now() - 1000) });
    await mail.processQueue();
    expect((await Email.findByPk(id)).status).toBe('Sent');
    mail.transports.failNext = 1;
    const lost = await mail.sendMail({ user, category: 'task', subject: 'Give up' });
    await mail.settle();
    await Email.update({ attempts: 4, next_attempt_at: new Date(Date.now() - 1000) }, { where: { email_id: lost } });
    mail.transports.failNext = 1;
    await mail.processQueue();
    row = await Email.findByPk(lost);
    expect(row.status).toBe('Failed');
    expect((await as('admin').post(`/emails/${lost}/retry`)).status).toBe(204);
    expect((await Email.findByPk(lost)).status).toBe('Sent');
  });
  test('two workers never send the same email', async () => {
    const now = new Date();
    const row = await Email.create({ to_email: 'x@example.com', category: 'task', subject: 'Once', text_body: 'a', html_body: 'a', status: 'Queued', attempts: 0, next_attempt_at: new Date(now - 1000), created_at: now });
    await Promise.all(Array.from({ length: 5 }, () => mail.deliver(row.email_id)));
    expect(mail.outbox.filter((m) => m.subject === 'Once').length).toBe(1);
  });
  test('the log is for administrators and shows no content', async () => {
    expect((await as('arjun').get('/emails')).status).toBe(403);
    const { body } = await as('admin').get('/emails');
    expect(body.emails[0]).not.toHaveProperty('text_body');
    expect((await as('admin').post('/emails/test', { to: 'me@example.com' })).body.status).toBe('Sent');
  });
  test('the daily digest lists overdue work', async () => {
    await as('rahul').put('/users/me', { daily_digest: true });
    expect(await jobs.sendDigests()).toBe(1);
    expect((await last('rahul', 'Your day')).text).toContain('Doctor availability rules');
  });
});

describe('account security', () => {
  test('time codes match the published test values', () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // RFC 6238, appendix B
    expect([59, 1111111109, 2000000000].map((s) => security.totp(secret, Math.floor(s / 30)))).toEqual(['287082', '081804', '279037']);
  });
  test('two-factor login: setup, login, no reuse, recovery code, off', async () => {
    expect((await as('vikram').post('/account/two-factor/setup', { password: 'wrong' })).status).toBe(422);
    const { secret, qr } = (await as('vikram').post('/account/two-factor/setup', { password: PASSWORD })).body;
    expect(qr).toMatch(/^data:image\/png/);
    expect((await User.findByPk(8)).totp_secret).not.toContain(secret);
    expect((await login('vikram')).body.access_token).toBeTruthy(); // Not on until a code is confirmed
    const step = security.currentStep();
    const on = await as('vikram').post('/account/two-factor/enable', { code: security.totp(secret, step - 1) });
    expect(on.body.recovery_codes).toHaveLength(8);
    const first = await login('vikram');
    expect(first.body).toEqual({ two_factor: true, ticket: expect.any(String) });
    expect(first.headers['set-cookie']).toBeUndefined();
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${first.body.ticket}`)).status).toBe(401);
    const { ticket } = first.body;
    expect((await post('/auth/two-factor', { ticket, code: security.totp(secret, step - 1) })).status).toBe(422); // Already used
    const good = security.totp(secret, security.currentStep());
    const both = await Promise.all([post('/auth/two-factor', { ticket, code: good }), post('/auth/two-factor', { ticket, code: good })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 422]);
    const [recovery] = on.body.recovery_codes;
    expect((await post('/auth/two-factor', { ticket, code: recovery })).status).toBe(200);
    expect((await post('/auth/two-factor', { ticket, code: recovery })).status).toBe(422);
    expect((await as('vikram').post('/account/two-factor/disable', { password: PASSWORD, code: on.body.recovery_codes[1] })).status).toBe(204);
    expect((await login('vikram')).body.access_token).toBeTruthy();
  });
  test('a new browser causes an alert, a known one does not', async () => {
    await login('ananya');
    expect(await mailTo('ananya', 'New login')).toHaveLength(0);
    await login('ananya', PASSWORD, 'Strange browser');
    expect((await mailTo('ananya', 'New login'))[0].text).toContain('Strange browser');
  });
  test('a device can be signed out from another one', async () => {
    const other = (await login('ananya', PASSWORD, 'Old laptop')).body.access_token;
    const list = (await as('ananya').get('/account/sessions')).body;
    const old = list.find((s) => s.user_agent === 'Old laptop');
    expect(list.filter((s) => s.current)).toHaveLength(1);
    expect((await as('rahul').delete(`/account/sessions/${old.session_id}`)).status).toBe(404);
    expect((await as('ananya').delete(`/account/sessions/${old.session_id}`)).status).toBe(204);
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${other}`)).status).toBe(401);
    expect((await as('ananya').get('/auth/me')).status).toBe(200);
  });
  test('logging out ends the session on the server', async () => {
    const session = await login('ananya');
    const cookie = session.headers['set-cookie'][0];
    await request(app).post('/api/auth/logout').set('Cookie', cookie);
    expect((await request(app).post('/api/auth/refresh').set('Cookie', cookie)).status).toBe(401);
  });
  test('new accounts confirm their address before they get emails', async () => {
    const made = await post('/auth/register', { full_name: 'Zoya Ali', email: email('zoya'), password: 'Zoya12345', account_type: 'Employee' });
    expect(made.body.user.email_verified).toBe(false);
    await as('kavita').post('/projects/2/members', { user_id: made.body.user.user_id });
    expect(await mailTo('zoya', 'added to a project')).toHaveLength(0);
    const token = (await last('zoya', 'Confirm')).text.match(/token=([0-9a-f]+)/)[1];
    expect((await post('/auth/verify-email', { token })).status).toBe(200);
    expect((await post('/auth/verify-email', { token })).status).toBe(400);
    await as('kavita').post('/tasks', { project_id: 2, task_title: 'For Zoya', assignee_ids: [made.body.user.user_id] });
    expect(await last('zoya', 'new task')).toBeTruthy();
  });
  test('an invited person chooses a password', async () => {
    expect((await as('admin').post('/users/invite', { full_name: 'Isha Rane', email: email('isha'), role_id: 3 })).status).toBe(201);
    const token = (await last('isha', 'invited')).text.match(/token=([0-9a-f]+)/)[1];
    expect((await post('/auth/verify-email', { token })).status).toBe(400); // Wrong kind of link
    const joined = await post('/auth/accept-invite', { token, password: 'Welcome123' });
    expect(joined.body.user).toMatchObject({ role: 'Team Leader', email_verified: true });
    expect((await post('/auth/accept-invite', { token, password: 'Welcome123' })).status).toBe(400);
  });
  test('API tokens are limited to reading and to project data', async () => {
    const { token } = (await as('rahul').post('/account/tokens', { name: 'Script', read_only: true, days: 5 })).body;
    const call = (method, url, data) => request(app)[method](`/api${url}`).set('Authorization', `Bearer ${token}`).send(data);
    expect((await call('get', '/projects')).status).toBe(200);
    expect((await call('get', '/projects/3')).status).toBe(404);
    expect((await call('post', '/tasks', { project_id: 2, task_title: 'No' })).status).toBe(403);
    for (const url of ['/users', '/account/sessions', '/auth/me']) expect((await call('get', url)).status).toBe(403);
    expect(JSON.stringify((await as('rahul').get('/account/tokens')).body)).not.toContain(token);
    await ApiToken.update({ expires_at: new Date(Date.now() - 1) }, { where: {} });
    expect((await call('get', '/projects')).status).toBe(401);
  });
});

describe('tasks', () => {
  test('labels, sprint and changes appear on the task and in its history', async () => {
    const id = await idOf('Calendar screen');
    expect((await as('kavita').put(`/tasks/${id}`, { label_ids: [1] })).status).toBe(422); // Label of project 1
    await as('kavita').put(`/tasks/${id}`, { label_ids: [4], priority: 'Critical' });
    const { body } = await as('kavita').get(`/tasks/${id}`);
    expect(body.labels).toEqual([{ label_id: 4, name: 'Release blocker', color: '#b42f30' }]);
    expect(body.history.map((h) => [h.field, h.old_value, h.new_value])).toEqual(expect.arrayContaining([['priority', 'High', 'Critical'], ['labels', null, 'Release blocker']]));
    expect(body.sprint_name).toBe('Sprint 3');
  });
  test('watchers hear about status changes', async () => {
    const id = await idOf('Calendar screen');
    await as('ananya').post(`/tasks/${id}/watch`);
    await as('kavita').post(`/tasks/${id}/move`, { status: 'In Review' });
    expect((await Notification.findOne({ where: { user_id: 9, title: 'Calendar screen is now In Review' } }))).toBeTruthy();
    expect((await as('client').post(`/tasks/${id}/watch`)).status).toBe(404);
  });
  test('custom fields check their type', async () => {
    const field = (await as('kavita').post('/projects/2/fields', { name: 'Severity', field_type: 'Choice', options: ['Minor', 'Major'] })).body;
    const id = await idOf('Doctor availability rules');
    expect((await as('rahul').put(`/tasks/${id}/fields/${field.field_id}`, { value: 'Huge' })).status).toBe(422);
    expect((await as('rahul').put(`/tasks/${id}/fields/${field.field_id}`, { value: 'Major' })).status).toBe(204);
    expect((await as('rahul').get(`/tasks/${id}`)).body.custom_fields[0]).toMatchObject({ name: 'Severity', value: 'Major' });
    expect((await as('rahul').post('/projects/2/fields', { name: 'X', field_type: 'Text' })).status).toBe(403);
  });
  test('a full board column refuses more tasks', async () => {
    const count = await Task.count({ where: { project_id: 2, status: 'In Progress' } });
    await as('kavita').put('/projects/2/wip-limits', { limits: { 'In Progress': count } });
    const blocked = await as('kavita').post(`/tasks/${await idOf('Accessibility review')}/move`, { status: 'In Progress' });
    expect([blocked.status, blocked.body.error]).toEqual([409, expect.stringContaining('is full')]);
    await as('kavita').put('/projects/2/wip-limits', { limits: { 'In Progress': null } });
    expect((await as('kavita').post(`/tasks/${await idOf('Accessibility review')}/move`, { status: 'In Progress' })).status).toBe(200);
  });
  test('bulk changes follow the rules of each project', async () => {
    const mine = await idOf('Accessibility review');
    const other = await idOf('Load testing');
    const { body } = await as('kavita').post('/tasks/bulk', { task_ids: [mine, other], action: 'priority', value: 'Low' });
    expect(body).toMatchObject({ done: 1, failed: [{ task: 'Load testing' }] });
    expect((await taskOf('Load testing')).priority).toBe('Medium');
    expect((await as('rahul').post('/tasks/bulk', { task_ids: [mine], action: 'delete' })).body.done).toBe(0);
  });
  test('CSV import shows problems first, then creates every task or none', async () => {
    const bad = 'Title,Assigned to,Due date\n"Write, test",rahul@example.com,2027-01-05\nX,Nobody,05/01/2027';
    const preview = (await as('kavita').post('/projects/2/import', { csv: bad, confirm: false })).body;
    expect(preview).toMatchObject({ total: 2, problems: [{ line: 3 }] });
    expect((await as('kavita').post('/projects/2/import', { csv: bad, confirm: true })).status).toBe(422);
    expect(await taskOf('Write, test')).toBeNull();
    const good = await as('kavita').post('/projects/2/import', { csv: bad.split('\n').slice(0, 2).join('\n'), confirm: true });
    expect(good.body).toEqual({ created: 1 });
    expect((await as('kavita').get('/projects/2/export.csv')).text).toContain('"Write, test"');
  });
  test('CSV cells cannot run as formulas', () => {
    expect(toCsv([['=1+1', '-5', 'a"b']])).toBe("\uFEFF'=1+1,-5,\"a\"\"b\"\r\n");
    expect(parseCsv('a;b\n"x\ny";2\n')).toEqual([['a', 'b'], ['x\ny', '2']]);
  });
});

describe('planning', () => {
  const t = (task_id, changes = {}) => ({ task_id, task_title: `T${task_id}`, status: 'Pending', estimated_hours: 12, actual_hours: 0, depends_on: [], assignees: [], start_date: null, due_date: null, ...changes });
  test('critical path', () => {
    // 1 (2 days) then 3 (4 days) is the longest chain. 2 (1 day) also leads to 3, so it can slip by one day.
    const result = planning.criticalPath([t(1), t(2, { estimated_hours: 6 }), t(3, { estimated_hours: 24, depends_on: [1, 2] }), t(4, { estimated_hours: 6 })], '2027-01-04');
    expect(result.finish).toBe('2027-01-09');
    expect(Object.fromEntries(result.tasks.map((x) => [x.task_id, x.slack]))).toEqual({ 1: 0, 2: 1, 3: 0, 4: 5 });
  });
  test('moving a date moves the tasks that wait, and keeps their length', () => {
    const list = [t(1, { start_date: '2027-01-01', due_date: '2027-01-05' }), t(2, { start_date: '2027-01-06', due_date: '2027-01-08', depends_on: [1] }), t(3, { start_date: '2027-01-20', due_date: '2027-01-21', depends_on: [2] }), t(4, { start_date: '2027-01-06', due_date: '2027-01-07' })];
    expect(planning.shiftPlan(list, 1, '2027-01-10').map((c) => [c.task_id, c.start_date, c.due_date])).toEqual([[2, '2027-01-11', '2027-01-13']]);
    expect(list[1].due_date).toBe('2027-01-08');
  });
  test('the forecast is repeatable, ordered, and later when one person does everything', () => {
    const work = [1, 2, 3, 4].map((i) => t(i, { assignees: [{ user_id: i }] }));
    const options = { today: '2027-01-04', endDate: '2027-01-06' };
    const shared = planning.simulate(work, options);
    const alone = planning.simulate(work.map((x) => ({ ...x, assignees: [{ user_id: 1 }] })), options);
    expect(planning.simulate(work, options)).toEqual(shared);
    expect(shared.likely <= shared.safe && shared.safe <= shared.very_safe).toBe(true);
    expect(alone.likely > shared.likely).toBe(true);
    expect(alone.chance_on_time).toBeLessThan(shared.chance_on_time);
  });
  test('earned value', () => {
    const tasks = [t(1, { status: 'Completed', due_date: '2027-01-01', estimated_hours: 10 }), t(2, { due_date: '2027-01-02', estimated_hours: 10 }), t(3, { due_date: '2027-03-01', estimated_hours: 20 })];
    expect(planning.earnedValue({ tasks, budget: 1000, spent: 500, today: '2027-01-10' })).toEqual({ budget: 1000, planned: 500, earned: 250, spent: 500, cost_index: 0.5, schedule_index: 0.5, estimate_at_completion: 2000 });
  });
  test('shifting is previewed before it is saved', async () => {
    const id = await idOf('Baseline forecast');
    const next = await taskOf('Feature engineering');
    const due = addDays(next.start_date, 3);
    const preview = (await as('arjun').post(`/tasks/${id}/shift`, { due_date: due, apply: false })).body;
    expect(preview.changes[0]).toMatchObject({ task_title: 'Feature engineering', start_date: addDays(due, 1) });
    expect((await taskOf('Feature engineering')).start_date).toBe(next.start_date);
    await as('arjun').post(`/tasks/${id}/shift`, { due_date: due, apply: true });
    expect((await taskOf('Feature engineering')).start_date).toBe(addDays(due, 1));
    expect((await as('vikram').post(`/tasks/${id}/shift`, { due_date: due, apply: true })).status).toBe(403);
  });
  test('sprints: one active, unfinished work moves on, velocity is measured', async () => {
    const made = (await as('kavita').post('/projects/2/sprints', { name: 'Sprint 4', start_date: addDays(today(), 9), end_date: addDays(today(), 20) })).body;
    expect((await as('kavita').post(`/projects/2/sprints/${made.sprint_id}/start`)).status).toBe(409);
    const open = await Task.count({ where: { sprint_id: 3, status: ['Pending', 'In Progress', 'In Review'] } });
    const done = await as('kavita').post('/projects/2/sprints/3/complete', { move_to: made.sprint_id });
    expect(done.body.moved).toBe(open);
    expect(await Task.count({ where: { sprint_id: made.sprint_id } })).toBe(open);
    expect((await as('kavita').post(`/projects/2/sprints/${made.sprint_id}/start`)).body.status).toBe('Active');
    const { body } = await as('rahul').get('/projects/2/sprints');
    expect(body.velocity).toBeCloseTo((40 + 48 + Number(done.body.completed_hours)) / 3, 1);
    expect((await as('rahul').post('/projects/2/sprints', { name: 'No', start_date: today(), end_date: today() })).status).toBe(403);
  });
  test('baselines report what changed', async () => {
    await as('arjun').post('/projects/1/baselines', { name: 'Plan A' });
    const task = await taskOf('Load testing');
    await as('arjun').put(`/tasks/${task.task_id}`, { due_date: addDays(task.due_date, 4) });
    await as('arjun').post('/tasks', { project_id: 1, task_title: 'Extra work', estimated_hours: 5 });
    const [line] = (await as('arjun').get('/projects/1/schedule')).body.baselines;
    expect(line.comparison).toMatchObject({ added: ['Extra work'], moved: [{ task_title: 'Load testing', days: 4 }] });
  });
  test('a template copies the plan without people or money', async () => {
    const saved = (await as('kavita').post('/projects/4/template', { name: 'Website' })).body;
    const made = (await as('arjun').post(`/templates/${saved.template_id}/projects`, { project_name: 'New site', start_date: '2027-02-01' })).body;
    const project = await Project.findByPk(made.project_id);
    expect(project).toMatchObject({ manager_id: 2, start_date: '2027-02-01', status: 'Pending', approval_status: 'Draft' });
    expect(Number(project.budget)).toBe(0);
    const tasks = await Task.findAll({ where: { project_id: made.project_id } });
    expect(tasks).toHaveLength(8);
    expect(tasks.every((x) => x.status === 'Pending' && x.start_date >= '2027-02-01')).toBe(true);
    expect((await query('SELECT COUNT(*) AS n FROM task_assignments JOIN tasks ON tasks.task_id = task_assignments.task_id WHERE project_id = :id', { id: made.project_id }))[0].n).toBe(0);
  });
  test('an approved change updates the project once', async () => {
    const before = await Project.findByPk(2);
    expect((await as('kavita').post('/changes/1/decision', { approved: true })).status).toBe(403);
    const both = await Promise.all([1, 2].map(() => as('admin').post('/changes/1/decision', { approved: true })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const after = await Project.findByPk(2);
    expect(Number(after.budget)).toBe(Number(before.budget) + 40000);
    expect(after.end_date > before.end_date).toBe(true);
    expect((await as('priya').get('/projects/1/changes')).status).toBe(200);
    expect((await as('rahul').get('/projects/2/changes')).body[0].budget_change).toBeNull();
  });
  test('goals follow linked projects and hide names the user may not see', async () => {
    const [goal] = (await as('vikram').get('/goals')).body;
    expect(goal.key_results.map((k) => k.can_open)).toEqual([false, false, false]);
    expect(goal.key_results[2].progress).toBe(50);
    expect((await as('vikram').post('/goals', { title: 'No right' })).status).toBe(403);
    expect((await as('kavita').post(`/goals/${goal.goal_id}/key-results`, { title: 'Hidden', project_id: 1 })).status).toBe(404);
  });
});

describe('time and money', () => {
  test('a submitted week is locked until it is returned', async () => {
    const id = await idOf('Doctor availability rules');
    const log = (day) => as('rahul').post(`/tasks/${id}/time`, { hours: 2, log_date: day });
    await log(today());
    const sheet = (await as('rahul').post('/timesheets', { week_start: today() })).body;
    expect(sheet.week_start).toBe(weekStart(today()));
    expect((await log(today())).status).toBe(409);
    expect((await as('rahul').post(`/timesheets/${sheet.timesheet_id}/decision`, { approved: true })).status).toBe(404);
    expect((await as('arjun').get('/time-approvals')).body.timesheets.map((s) => s.full_name)).toContain('Rahul Sharma');
    expect((await as('kavita').post(`/timesheets/${sheet.timesheet_id}/decision`, { approved: false })).status).toBe(422);
    expect((await as('kavita').post(`/timesheets/${sheet.timesheet_id}/decision`, { approved: false, note: 'Add notes' })).status).toBe(200);
    expect((await log(today())).status).toBe(201);
    expect((await as('rahul').post('/timesheets', { week_start: today() })).body.status).toBe('Submitted');
  });
  test('approved leave lowers capacity, and nobody approves their own', async () => {
    const capacity = async () => (await metrics.workload([9]))[0].capacity_hours;
    const before = await capacity();
    expect((await as('ananya').post('/leave/1/decision', { approved: true })).status).toBe(404);
    expect((await as('kavita').post('/leave/1/decision', { approved: true })).status).toBe(200);
    expect(await capacity()).toBeLessThan(before);
    expect((await as('ananya').post('/leave', { start_date: addDays(today(), 6), end_date: addDays(today(), 8) })).status).toBe(409);
    await LeaveRequest.update({ start_date: today() }, { where: { leave_id: 1 } });
    await jobs.updateLeaveStatus();
    expect((await User.findByPk(9)).availability_status).toBe('On Leave');
  });
  test('hours are billed once, and the client sees only sent invoices', async () => {
    const period = { from_date: addDays(today(), -90), to_date: today(), due_date: addDays(today(), 30), rate: 1000, tax_percent: 18 };
    const hours = await TimeLog.sum('hours', { where: { task_id: (await Task.findAll({ where: { project_id: 1 } })).map((x) => x.task_id) } });
    const both = await Promise.all([1, 2].map(() => as('arjun').post('/projects/1/invoices', period)));
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    const { body } = both.find((r) => r.status === 201);
    expect(Number(body.subtotal)).toBeCloseTo(hours * 1000, 0);
    expect(Number(body.total)).toBeCloseTo(hours * 1180, 0);
    expect((await as('client').get('/projects/1/invoices')).body.invoices).toHaveLength(0);
    expect((await as('client').get(`/projects/1/invoices/${body.invoice_id}/pdf`)).status).toBe(404);
    await as('arjun').patch(`/projects/1/invoices/${body.invoice_id}`, { status: 'Sent' });
    expect((await as('client').get(`/projects/1/invoices/${body.invoice_id}/pdf`)).status).toBe(200);
    expect((await as('clinic').get(`/projects/1/invoices/${body.invoice_id}/pdf`)).status).toBe(404);
    expect((await as('priya').get('/projects/1/invoices')).status).toBe(403);
    expect((await as('client').get('/projects/1/invoices')).body).not.toHaveProperty('rate');
    expect((await as('arjun').delete(`/projects/1/invoices/${body.invoice_id}`)).status).toBe(409);
  });
});

describe('knowledge', () => {
  test('two editors cannot overwrite each other', async () => {
    const save = (name, text) => as(name).put('/projects/2/wiki/1', { title: 'Booking rules', body: text, version: 1 });
    const both = await Promise.all([save('rahul', 'First'), save('kavita', 'Second')]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const { body } = await as('rahul').get('/projects/2/wiki/1');
    expect(body.versions.map((v) => v.version)).toEqual([2, 1]);
    expect((await as('rahul').get('/projects/2/wiki/1/versions/1')).body.body).toContain('Cancellation');
    expect((await as('arjun').get('/projects/2/wiki/1')).status).toBe(404);
    expect((await as('arjun').get('/projects/1/wiki/1')).status).toBe(404);
    expect((await as('rahul').delete('/projects/2/wiki/2')).status).toBe(403);
  });
  test('search finds only what the user may see', async () => {
    const find = async (name, q) => (await as(name).get(`/search?q=${encodeURIComponent(q)}`)).body.map((r) => `${r.kind}: ${r.title}`);
    expect(await find('vikram', 'booking')).toEqual([]);
    expect(await find('rahul', 'booking')).toEqual(expect.arrayContaining(['Task: Booking API', 'Wiki: Booking rules']));
    expect((await find('rahul', `T-${await idOf('Booking API')}`))[0]).toBe('Task: Booking API');
    expect(await find('client', 'a')).toEqual([]);
    expect(await find('client', 'clinic')).toEqual([]);
    expect(await find('rahul', '%%')).toEqual([]);
  });
  test('the calendar link gives a valid feed until it is replaced', async () => {
    const { path } = (await as('kavita').post('/account/calendar')).body;
    const feed = await request(app).get(path);
    expect(feed.headers['content-type']).toContain('text/calendar');
    expect(feed.text).toContain('SUMMARY:Milestone: App release');
    expect(feed.text).toContain('SUMMARY:Daily stand-up');
    expect(feed.text.split('\r\n').every((line) => Buffer.byteLength(line) <= 75)).toBe(true);
    await as('kavita').post('/account/calendar');
    expect((await request(app).get(path)).status).toBe(404);
    expect((await as('kavita').get(`/calendar?from=${today()}&to=${addDays(today(), 30)}&scope=all`)).body.tasks.length).toBeGreaterThan(0);
  });
  test('scheduled reports go out once a day as PDF, with the rights of today', async () => {
    await as('arjun').post('/report-schedules', { report_type: 'budget', frequency: 'Weekly' });
    expect(await jobs.sendScheduledReports('2027-01-05')).toBe(0); // A Tuesday
    expect(await jobs.sendScheduledReports('2027-01-04')).toBe(1);
    expect(await jobs.sendScheduledReports('2027-01-04')).toBe(0);
    expect((await last('arjun', 'Weekly report')).attachment.data.subarray(0, 5).toString()).toBe('%PDF-');
    await User.update({ role_id: 4 }, { where: { user_id: 2 } });
    expect(await jobs.sendScheduledReports('2027-01-11')).toBe(0);
    await User.update({ role_id: 2 }, { where: { user_id: 2 } });
    expect((await as('priya').post('/report-schedules', { report_type: 'budget', frequency: 'Daily' })).status).toBe(403);
    await ReportSchedule.destroy({ where: {} });
  });
});

describe('automation', () => {
  test('rules run for matching tasks and do not start each other', async () => {
    const make = (data) => as('kavita').post('/projects/2/automations', { name: 'Rule', trigger_event: 'task.created', ...data });
    expect((await make({ action: 'assign', action_value: '8' })).status).toBe(422); // Not in this project
    await make({ condition_priority: 'Critical', action: 'assign', action_value: '9' });
    await make({ condition_priority: 'Critical', action: 'add_label', action_value: '4' });
    const create = async (priority) => (await as('kavita').post('/tasks', { project_id: 2, task_title: `Rule ${priority}`, priority })).body;
    const hit = await create('Critical');
    expect(hit.assignees.map((a) => a.full_name)).toEqual(['Ananya Das']);
    expect(hit.labels.map((l) => l.name)).toEqual(['Release blocker']);
    expect((await create('Low')).assignees).toEqual([]);
    expect((await Automation.findAll({ where: { trigger_event: 'task.created' } })).map((a) => a.run_count)).toEqual([1, 1]);
  });
  test('overdue rules tell the manager', async () => {
    await as('kavita').post('/tasks', { project_id: 2, task_title: 'Just late', priority: 'Critical', due_date: addDays(today(), -1) });
    expect(await jobs.automateOverdue()).toBeGreaterThan(0);
    expect(await Notification.count({ where: { user_id: 3, title: 'A critical task is overdue', body: 'Just late' } })).toBe(1);
  });
  test('webhooks cannot reach private addresses', async () => {
    const make = (url) => as('kavita').post('/projects/2/webhooks', { name: 'Hook', url, format: 'Slack', events: ['task.created'] });
    for (const url of ['http://example.com', 'https://localhost/x', 'https://127.0.0.1/', 'https://2130706433/', 'https://[::1]/', 'https://169.254.169.254/latest', 'https://[::ffff:10.0.0.1]/', 'not a url']) expect((await make(url)).status).toBe(422);
    const error = await new Promise((resolve) => { events.safeLookup('localhost', {}, resolve); });
    expect(error.message).toBe('This address is not public.');
    expect(['8.8.8.8', '2606:4700::1'].map(events.isPrivate)).toEqual([false, false]);
    expect((await as('imran').post('/projects/2/webhooks', { name: 'Hook', url: 'https://hooks.example.com/a', format: 'JSON', events: ['task.created'] })).status).toBe(403);
  });
  test('webhooks are signed, and secrets stay hidden', async () => {
    const sent = [];
    const spy = jest.spyOn(axios, 'post').mockImplementation(async (url, payload, options) => { sent.push({ url, payload, options }); return { status: 200 }; });
    const { secret } = (await as('kavita').post('/projects/2/webhooks', { name: 'Hook', url: 'https://hooks.example.com/secret-path', format: 'JSON', events: ['task.created'] })).body;
    await as('kavita').post('/tasks', { project_id: 2, task_title: 'Hooked' });
    await waitFor(() => sent.length > 0);
    spy.mockRestore();
    expect(JSON.parse(sent[0].payload)).toMatchObject({ event: 'task.created', task: { title: 'Hooked' } });
    expect(sent[0].options.headers['X-Signature-256']).toBe(`sha256=${crypto.createHmac('sha256', secret).update(sent[0].payload).digest('hex')}`);
    expect(sent[0].options.maxRedirects).toBe(0);
    const settings = JSON.stringify((await as('imran').get('/projects/2/settings')).body);
    expect(settings).toContain('hooks.example.com');
    expect(settings).not.toContain('secret-path');
    expect((await Webhook.findOne()).url).not.toContain('hooks.example.com');
  });
  test('GitHub commits link to tasks of this project only', async () => {
    const { secret, path } = (await as('kavita').post('/projects/2/github')).body;
    const [mine, other] = [await idOf('SMS and email reminders'), await idOf('Load testing')];
    const commit = (n, message) => ({ id: String(n).repeat(40), message, author: { name: 'Rahul' }, url: 'https://github.com/a/b/commit/1', timestamp: new Date().toISOString() });
    const payload = JSON.stringify({ commits: [commit(1, `Fixes T-${mine}`), commit(2, `See T-${other} and T-999999`)] });
    const push = (signature) => request(app).post(path).set({ 'Content-Type': 'application/json', 'X-GitHub-Event': 'push', 'X-Hub-Signature-256': signature }).send(payload);
    expect((await push('sha256=bad')).status).toBe(401);
    const signature = `sha256=${crypto.createHmac('sha256', secret).update(payload).digest('hex')}`;
    expect((await push(signature)).body).toEqual({ linked: 1 });
    expect((await push(signature)).body).toEqual({ linked: 0 }); // GitHub may deliver twice
    const { body } = await as('rahul').get(`/tasks/${mine}`);
    expect(body).toMatchObject({ status: 'In Review', commits: [{ message: `Fixes T-${mine}` }] });
    expect(body.history[0]).toMatchObject({ source: 'GitHub', new_value: 'In Review' });
    expect((await request(app).post('/api/hooks/github/1').set('X-Hub-Signature-256', signature).send({})).status).toBe(401);
  });
});

test('clients reach none of the internal pages', async () => {
  for (const url of ['/projects/1/sprints', '/projects/1/schedule', '/projects/1/wiki', '/projects/1/changes', '/projects/1/settings', '/projects/1/export.csv', '/goals', '/leave', '/timesheets/week', '/time-approvals', '/templates', '/emails', `/calendar?from=${today()}&to=${today()}`, '/report-schedules']) {
    expect([url, (await as('client').get(url)).status]).toEqual([url, 403]);
  }
});

describe('overview, team and looks', () => {
  test('project colors and portraits are limited to the choices', async () => {
    expect((await as('kavita').put('/projects/2', { color: '#c9b6ff' })).status).toBe(200);
    expect((await as('kavita').put('/projects/2', { color: 'url(x)' })).status).toBe(422);
    expect((await as('rahul').put('/users/me', { portrait: 'p9' })).body.portrait).toBe('p9');
    expect((await as('rahul').put('/users/me', { portrait: '<svg>' })).status).toBe(422);
    const { body } = await as('rahul').get('/workspace');
    expect(body.projects.find((p) => p.project_id === 2)).toMatchObject({ color: '#c9b6ff', can_lead: false });
    expect(body.people.find((p) => p.full_name === 'Rahul Sharma').portrait).toBe('p9');
  });
  test('a client sees only its own projects and no staff', async () => {
    const { body } = await as('client').get('/workspace');
    expect(body.people).toEqual([]);
    expect(body.projects.map((p) => p.project_id)).toEqual([1]);
    expect((await as('client').get('/plan')).status).toBe(403);
    expect((await as('rahul').get('/team')).status).toBe(403);
  });
  test('the plan compares open hours with an even pace', async () => {
    const { body } = await as('kavita').get('/plan');
    const rows = await query(`SELECT SUM(estimated_hours) AS total, SUM(IF(status = 'Completed', 0, estimated_hours)) AS open FROM tasks JOIN projects p ON p.project_id = tasks.project_id WHERE p.manager_id = 3 AND p.status = 'Active'`.replaceAll(' status =', ' tasks.status =').replace('IF(status', 'IF(tasks.status'));
    expect(body.total).toBeCloseTo(Number(rows[0].total), 0);
    expect(body.left).toBeCloseTo(Number(rows[0].open), 0);
    expect(body.history[0].planned).toBeCloseTo(body.total, 0);
    expect(body.history.at(-1)).toMatchObject({ planned: 0, remaining: null });
    expect(body.history.find((p) => p.day === today()).remaining).toBeCloseTo(body.left, 0);
  });
  test('a suggestion goes to a project member with the skills and the time', async () => {
    const rahul = await User.findOne({ where: { email: email('rahul') } });
    await rahul.update({ weekly_capacity_hours: 10 });
    const { body } = await as('kavita').get('/team');
    const { move } = body;
    expect(move.from.full_name).toBe('Rahul Sharma');
    const to = body.people.find((p) => p.user_id === move.to.user_id);
    expect(to.capacity_hours - to.hours_due).toBeGreaterThanOrEqual(move.task.hours);
    const [task, person] = [await Task.findByPk(move.task.task_id), await User.findByPk(move.to.user_id)];
    const words = (s) => s.toLowerCase().split(',').map((x) => x.trim());
    if (task.required_skills) expect(words(task.required_skills).some((s) => words(person.skills).includes(s))).toBe(true);
    expect((await as('kavita').put(`/tasks/${move.task.task_id}`, { assignee_ids: [move.to.user_id] })).body.assignees).toEqual([{ user_id: move.to.user_id, full_name: move.to.full_name }]);
  });
});

test('optional fields can be emptied, and fields that are not sent stay', async () => {
  const id = await idOf('Accessibility review');
  const before = await Task.findByPk(id);
  expect(before.due_date && before.start_date).toBeTruthy();
  expect((await as('kavita').put(`/tasks/${id}`, { due_date: null, description: null, sprint_id: null })).status).toBe(200);
  const after = await Task.findByPk(id);
  expect(after).toMatchObject({ due_date: null, description: null, sprint_id: null, start_date: before.start_date, task_title: before.task_title, priority: before.priority });
  expect((await as('rahul').put('/users/me', { phone: '123', portrait: 'p3' })).body).toMatchObject({ phone: '123', portrait: 'p3' });
  expect((await as('rahul').put('/users/me', { phone: null, portrait: null })).body).toMatchObject({ phone: null, portrait: null, full_name: 'Rahul Sharma' });
  expect((await as('kavita').put('/projects/2', { client_id: null })).status).toBe(200);
  expect((await Project.findByPk(2)).client_id).toBeNull();
});

describe('emails about task activity', () => {
  const count = async (name, subject) => (await mailTo(name, subject)).length;
  let id;
  beforeAll(async () => {
    id = (await as('kavita').post('/tasks', { project_id: 2, task_title: 'Mail check', assignee_ids: [6], due_date: today(), priority: 'Low' })).body.task_id;
  });
  test('a new task arrives with its details', async () => {
    const message = (await mailTo('rahul', 'You have a new task')).at(-1);
    expect(message.text).toContain('Project: Clinic Appointment App');
    expect(message.text).toContain('Assigned to: Rahul Sharma');
  });
  test('a status change reaches the manager, but not the person who made it', async () => {
    const own = await count('rahul', 'Mail check');
    await as('rahul').post(`/tasks/${id}/move`, { status: 'In Progress' });
    const message = await last('kavita', 'Mail check is now In Progress');
    expect(message.text).toContain('By Rahul Sharma');
    expect(message.text).toContain('Status: Pending → In Progress');
    expect(await count('rahul', 'Mail check')).toBe(own);
  });
  test('several changes come in one email, with old and new values', async () => {
    const before = await count('rahul', 'Mail check was changed');
    await as('kavita').put(`/tasks/${id}`, { priority: 'High', due_date: addDays(today(), 5), description: 'New text' });
    expect(await count('rahul', 'Mail check was changed')).toBe(before + 1);
    const { text } = await last('rahul', 'Mail check was changed');
    expect(text).toContain('Priority: Low → High');
    expect(text).toMatch(/Due date: \d+ \w+ \d{4} → \d+ \w+ \d{4}/);
    expect(text).toContain('The description was changed');
    await as('kavita').put(`/tasks/${id}`, { priority: 'High' });
    expect(await count('rahul', 'Mail check was changed')).toBe(before + 1);
  });
  test('subtasks, comments and files are emailed', async () => {
    const subtask = (await as('rahul').post(`/tasks/${id}/subtasks`, { title: 'Write it' })).body;
    expect(await count('kavita', 'New subtask in Mail check')).toBe(1);
    await as('rahul').patch(`/tasks/${id}/subtasks/${subtask.subtask_id}`, { is_done: true });
    expect(await count('kavita', 'Subtask done in Mail check')).toBe(1);
    await as('rahul').post(`/tasks/${id}/comments`, { body: 'Almost ready' });
    expect((await last('kavita', 'New comment on Mail check')).text).toContain('Rahul Sharma wrote:');
    const file = await request(app).post(`/api/tasks/${id}/attachments`).set('Authorization', `Bearer ${tokens.rahul}`).attach('file', Buffer.from('a'), 'notes.txt');
    expect(file.status).toBe(201);
    expect((await last('kavita', 'New file in Mail check')).text).toContain('notes.txt');
  });
  test('a review sends one email to each person, not two', async () => {
    const before = (await mailTo('kavita')).length;
    await as('rahul').post(`/tasks/${id}/move`, { status: 'In Review' });
    expect((await mailTo('kavita')).length).toBe(before + 1);
    const rahul = (await mailTo('rahul')).length;
    await as('kavita').post(`/tasks/${id}/review`, { approved: true });
    expect((await mailTo('rahul')).length).toBe(rahul + 1);
    expect(await last('rahul', 'Task approved')).toBeTruthy();
  });
  test('a person who is replaced hears it, and so does the new one', async () => {
    const other = (await as('kavita').post('/tasks', { project_id: 2, task_title: 'Hand over', assignee_ids: [6] })).body.task_id;
    await as('kavita').put(`/tasks/${other}`, { assignee_ids: [9] });
    expect((await last('rahul', 'You were taken off a task')).text).toContain('Hand over');
    expect((await last('ananya', 'You have a new task')).text).toContain('Hand over');
    expect(await count('ananya', 'Hand over was changed')).toBe(0);
    await as('kavita').delete(`/tasks/${other}`);
    expect(await last('ananya', 'Hand over was deleted')).toBeTruthy();
  });
  test('activity emails can be switched off, and clients never get them', async () => {
    await as('rahul').put('/account/emails', { categories: { activity: false } });
    const before = (await mailTo('rahul')).length;
    await as('kavita').put(`/tasks/${id}`, { priority: 'Medium' });
    expect((await mailTo('rahul')).length).toBe(before);
    await as('rahul').put('/account/emails', { categories: { activity: true } });
    expect((await mailTo('clinic', 'Mail check')).length).toBe(0);
  });
  test('a skipped demo address is marked in the log and not tried again', async () => {
    const real = mail.skips;
    mail.skips = () => true;
    const row = await mail.sendMail({ user: await User.findByPk(6), category: 'task', subject: 'Skip me' });
    await mail.settle();
    mail.skips = real;
    expect(await Email.findByPk(row)).toMatchObject({ status: 'Failed', attempts: 1, last_error: expect.stringContaining('demo address') });
    expect(await count('rahul', 'Skip me')).toBe(0);
  });
  test('demo addresses are skipped when a real provider is used', () => {
    expect(mail.skips('smtp', 'rahul@example.com')).toBe(true);
    expect(mail.skips('smtp', 'someone@gmail.com')).toBe(false);
    expect(mail.skips('smtp', 'me@myexample.com')).toBe(false);
    expect(mail.skips('print', 'rahul@example.com')).toBe(false);
  });
  test('an administrator can correct an email address', async () => {
    expect((await as('kavita').put('/users/6', { email: 'x@y.com' })).status).toBe(403);
    expect((await as('admin').put('/users/12', { email: 'rahul@example.com' })).status).toBe(409);
    expect((await as('admin').put('/users/12', { email: 'nonsense' })).status).toBe(422);
    expect((await as('admin').put('/users/12', { email: 'Rohan.New@example.com' })).status).toBe(200);
    expect((await User.findByPk(12)).email).toBe('rohan.new@example.com');
    expect(await last('rohan', 'Your login email was changed')).toBeTruthy();
    expect(await last('rohan.new', 'Your login email was changed')).toBeTruthy();
  });
});

describe('emails from the task and meeting screens', () => {
  const start = new Date(Date.now() + 3 * 86400000); start.setUTCHours(4, 30, 0, 0);
  const meeting = (extra) => ({ title: 'Design review', project_id: 2, start_time: start, end_time: new Date(+start + 1800000), location: 'https://meet.example.com/x', agenda: 'Colors, fonts; icons', participant_ids: [6, 9], ...extra });
  const count = async (name, subject) => (await mailTo(name, subject)).length;
  let id;
  let task;
  beforeAll(async () => { task = (await as('kavita').post('/tasks', { project_id: 2, task_title: 'Mail button', assignee_ids: [6] })).body.task_id; });

  test('an invitation has the time, the place and a calendar file', async () => {
    id = (await as('kavita').post('/meetings', meeting())).body.meeting_id;
    const message = await last('rahul', 'Invitation: Design review');
    expect(message.text).toMatch(/When: .*10:00 am to 10:30 am \(Asia\/Kolkata\)/);
    expect(message.text).toContain('Where: https://meet.example.com/x');
    expect(message.text).toContain('Agenda:\nColors, fonts; icons');
    expect(message.attachment.name).toBe('meeting.ics');
    const file = message.attachment.data.toString();
    expect(file).toContain('BEGIN:VCALENDAR');
    expect(file).toContain(`DTSTART:${start.toISOString().replace(/[-:]|\.\d{3}/g, '')}`);
    expect(file).toContain('Colors\\, fonts\\; icons');
    expect(await count('kavita', 'Invitation: Design review')).toBe(0);
  });
  test('a change lists what is different, and nothing is sent when nothing changed', async () => {
    await as('kavita').put(`/meetings/${id}`, meeting());
    expect(await count('rahul', 'Meeting changed: Design review')).toBe(0);
    await as('kavita').put(`/meetings/${id}`, meeting({ location: 'Room 4', participant_ids: [6, 5] }));
    expect((await last('rahul', 'Meeting changed: Design review')).text).toContain('Where: https://meet.example.com/x → Room 4');
    expect(await count('imran', 'Invitation: Design review')).toBe(1);
    expect(await count('ananya', 'You no longer need to attend: Design review')).toBe(1);
  });
  test('people can be emailed about a meeting, with its notes', async () => {
    await as('kavita').put(`/meetings/${id}/notes`, { notes: 'We keep the blue menu.' });
    const { status, body } = await as('rahul').post(`/meetings/${id}/email`, { user_ids: [3, 5], message: 'See the decision', include_notes: true });
    expect(status).toBe(200);
    expect(body.results.map((r) => r.sent)).toEqual([true, true]);
    const { text } = await last('kavita', 'Notes from: Design review');
    expect(text).toContain('Rahul Sharma wrote:\n\nSee the decision');
    expect(text).toContain('We keep the blue menu.');
    expect((await as('rahul').post(`/meetings/${id}/email`, { user_ids: [9] })).status).toBe(422);
    expect((await as('ananya').post(`/meetings/${id}/email`, { user_ids: [6] })).status).toBe(403);
    expect((await as('kavita').post(`/meetings/${id}/email`, { user_ids: [] })).status).toBe(422);
  });
  test('cancelling tells everyone', async () => {
    await as('kavita').delete(`/meetings/${id}`);
    expect((await last('rahul', 'Meeting cancelled: Design review')).text).toContain('Where: Room 4');
  });
  test('people can be emailed about a task', async () => {
    const { body } = await as('kavita').post(`/tasks/${task}/email`, { user_ids: [6, 9], message: 'Can you start today?' });
    expect(body.results).toEqual([expect.objectContaining({ full_name: 'Ananya Das', sent: true }), expect.objectContaining({ full_name: 'Rahul Sharma', sent: true })]);
    expect((await last('rahul', 'About the task: Mail button')).text).toContain('Can you start today?');
    expect((await as('kavita').post(`/tasks/${task}/email`, { user_ids: [2] })).status).toBe(422);
    expect((await as('ananya').post(`/tasks/${task}/email`, { user_ids: [6] })).status).toBe(403);
    expect((await as('client').post(`/tasks/${task}/email`, { user_ids: [6] })).status).toBe(404);
  });
  test('a person who switched emails off gets none, and the sender sees it', async () => {
    await as('rahul').put('/account/emails', { email_notifications: false });
    const before = await count('rahul');
    const { body } = await as('kavita').post(`/tasks/${task}/email`, { user_ids: [6] });
    expect(body.results[0]).toMatchObject({ sent: false, reason: 'Has switched emails off' });
    expect(await count('rahul')).toBe(before);
    await as('rahul').put('/account/emails', { email_notifications: true });
  });
  test('emails can be left out for one change, but the bell still shows it', async () => {
    const before = await count('rahul');
    const quiet = (await as('kavita').post('/tasks', { project_id: 2, task_title: 'No mail', assignee_ids: [6], send_email: false })).body.task_id;
    await as('kavita').put(`/tasks/${quiet}`, { priority: 'High', send_email: false });
    await as('kavita').post(`/tasks/${quiet}/move`, { status: 'In Progress', send_email: false });
    const silent = (await as('kavita').post('/meetings', meeting({ title: 'Silent', send_email: false }))).body;
    expect(await count('rahul')).toBe(before);
    expect(await Notification.count({ where: { user_id: 6, title: ['No mail was changed', 'No mail is now In Progress', 'Invitation: Silent'] } })).toBe(3);
    await as('kavita').delete(`/meetings/${silent.meeting_id}`);
  });
});

describe('overdue tasks', () => {
  const deadlines = require('../services/deadlineService');
  let late;
  beforeAll(async () => {
    late = (await as('kavita').post('/tasks', { project_id: 2, task_title: 'Late one', assignee_ids: [6], start_date: addDays(today(), -9), due_date: addDays(today(), -2) })).body.task_id;
  });
  test('reminders come on the first three days and then once a week', () => {
    expect([1, 2, 3, 4, 6, 7, 14, 15].map(deadlines.remindOn)).toEqual([true, true, true, false, false, true, true, false]);
  });
  test('the person doing it and the manager are told, once a day', async () => {
    await deadlines.remindDeadlines();
    expect((await last('rahul', 'Overdue by 2 days: Late one')).text).toContain('Explain the delay');
    const list = await last('kavita', 'overdue in your projects');
    expect(list.text).toContain('Late one (Clinic Appointment App): 2 days late, Rahul Sharma, Pending');
    expect(await deadlines.remindDeadlines()).toEqual({ reminders: 0, summaries: 0 });
    expect(await Notification.count({ where: { user_id: 6, title: 'Overdue by 2 days: Late one' } })).toBe(1);
  });
  test('the person doing it can explain the delay and suggest a date', async () => {
    expect((await as('ananya').post(`/tasks/${late}/delay`, { reason: 'Waiting for design' })).status).toBe(403);
    expect((await as('rahul').post(`/tasks/${late}/delay`, { reason: 'no' })).status).toBe(422);
    expect((await as('rahul').post(`/tasks/${late}/delay`, { reason: 'Waiting for design', new_due_date: addDays(today(), -1) })).status).toBe(422);
    expect((await as('rahul').post(`/tasks/${late}/delay`, { reason: 'Waiting for the design files', new_due_date: addDays(today(), 3) })).status).toBe(201);
    const { text } = await last('kavita', 'Rahul Sharma explained the delay of Late one');
    expect(text).toContain('Waiting for the design files');
    expect(text).toContain('Suggested new due date');
    expect((await as('kavita').get(`/tasks/${late}`)).body.comments.at(-1).body).toContain('Reason for the delay: Waiting for the design files');
  });
  test('a leader can remind everyone now, with one email per person', async () => {
    expect((await as('client').post('/reminders/overdue', {})).status).toBe(403);
    expect((await as('rahul').post('/reminders/overdue', {})).body).toEqual({ results: [], tasks: 0 });
    const { body } = await as('kavita').post('/reminders/overdue', { task_ids: [late], message: 'Please finish this week' });
    expect(body.results).toEqual([expect.objectContaining({ full_name: 'Rahul Sharma', sent: true, tasks: 1 })]);
    const { text } = await last('rahul', 'Reminder: Late one is overdue');
    expect(text).toContain('Kavita Rao wrote:\n\nPlease finish this week');
    const all = (await as('kavita').post('/reminders/overdue', {})).body;
    expect(all.tasks).toBeGreaterThan(1);
    expect(new Set(all.results.map((r) => r.user_id)).size).toBe(all.results.length);
  });
  test('work in review is not chased', async () => {
    await as('rahul').post(`/tasks/${late}/move`, { status: 'In Progress' });
    await as('rahul').post(`/tasks/${late}/move`, { status: 'In Review' });
    const { body } = await as('kavita').post('/reminders/overdue', { task_ids: [late] });
    expect(body.results).toEqual([]);
  });
});
