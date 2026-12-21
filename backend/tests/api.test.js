/** Integration tests against a real MySQL database. Run: npm test */
const http = require('http');
const request = require('supertest');
const { io } = require('socket.io-client');
const app = require('../app');
const setup = require('../utils/setupDatabase');
const { sequelize, query, User, Task, Meeting, Notification } = require('../models');
const sockets = require('../sockets');
const { remindMeetings } = require('../services/jobs');
const { remindDeadlines } = require('../services/deadlineService');
const { today, addDays, addMonth } = require('../utils/dates');

const PASSWORD = 'Password@123';
const tokens = {};
const login = async (name) => (await request(app).post('/api/auth/login').send({ email: `${name}@example.com`, password: PASSWORD })).body.access_token;
const as = (name) => Object.fromEntries(['get', 'post', 'put', 'patch', 'delete'].map((method) =>
  [method, (url, data) => { const call = request(app)[method](`/api${url}`).set('Authorization', `Bearer ${tokens[name]}`); return data ? call.send(data) : call; }]));
const idOf = async (title) => (await Task.findOne({ where: { task_title: title } })).task_id;

// Demo data: Arjun manages projects 1, 3 and 5. Kavita manages 2 and 4. Priya leads 1. Rahul works in 1 and 2.
beforeAll(async () => {
  await setup({ reset: true });
  for (const name of ['admin', 'arjun', 'kavita', 'priya', 'rahul', 'vikram', 'client', 'clinic']) tokens[name] = await login(name);
});
afterAll(() => sequelize.close());

describe('login and accounts', () => {
  test('wrong password and unknown email get the same answer', async () => {
    const wrong = await request(app).post('/api/auth/login').send({ email: 'rahul@example.com', password: 'nope' });
    const unknown = await request(app).post('/api/auth/login').send({ email: 'nobody@example.com', password: 'nope' });
    expect([wrong.status, unknown.status]).toEqual([401, 401]);
    expect(wrong.body).toEqual(unknown.body);
  });
  test('nobody can register as an administrator', async () => {
    const base = { full_name: 'New Person', email: 'new@example.com', password: 'Secret123' };
    expect((await request(app).post('/api/auth/register').send({ ...base, account_type: 'Administrator' })).status).toBe(422);
    const made = await request(app).post('/api/auth/register').send({ ...base, account_type: 'Employee', role_id: 1 });
    expect(made.status).toBe(201);
    expect(made.body.user.role).toBe('Employee');
    expect(JSON.stringify(made.body)).not.toContain('password_hash');
  });
  test('the refresh cookie starts a new session, and a password change ends old ones', async () => {
    const first = await request(app).post('/api/auth/login').send({ email: 'new@example.com', password: 'Secret123' });
    const cookie = first.headers['set-cookie'][0];
    expect(cookie).toMatch(/HttpOnly/);
    expect((await request(app).post('/api/auth/refresh').set('Cookie', cookie)).status).toBe(200);
    const change = await request(app).post('/api/auth/change-password').set('Authorization', `Bearer ${first.body.access_token}`).send({ current_password: 'Secret123', new_password: 'Changed456' });
    expect(change.status).toBe(200);
    expect((await request(app).post('/api/auth/refresh').set('Cookie', cookie)).status).toBe(401);
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${first.body.access_token}`)).status).toBe(401);
  });
  test('a reset link works once and expires', async () => {
    const crypto = require('crypto');
    const set = (token, minutes) => User.update({ reset_token_hash: crypto.createHash('sha256').update(token).digest('hex'), reset_token_expires: new Date(Date.now() + minutes * 60000) }, { where: { email: 'new@example.com' } });
    const reset = (token) => request(app).post('/api/auth/reset-password').send({ token, password: 'Another789' });
    await set('a'.repeat(64), -1);
    expect((await reset('a'.repeat(64))).status).toBe(400);
    await set('b'.repeat(64), 5);
    expect((await reset('b'.repeat(64))).status).toBe(200);
    expect((await reset('b'.repeat(64))).status).toBe(400);
  });
  test('a deactivated user is locked out at once', async () => {
    const { user_id: id } = await User.findOne({ where: { email: 'new@example.com' } });
    const session = await request(app).post('/api/auth/login').send({ email: 'new@example.com', password: 'Another789' });
    expect((await as('admin').put(`/users/${id}`, { is_active: false })).status).toBe(200);
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${session.body.access_token}`)).status).toBe(401);
  });
  test('the last administrator cannot lose access', async () => {
    expect((await as('admin').put('/users/1', { is_active: false })).status).toBe(409);
    expect((await as('admin').put('/users/1', { role_id: 4 })).status).toBe(409);
    expect((await as('admin').put('/roles/1/permissions', { permissions: [] })).status).toBe(409);
    expect((await as('admin').get('/auth/me')).body.permissions).toContain('roles.manage');
  });
});

describe('who can see and do what', () => {
  test.each([
    ['rahul', 'get', '/projects/3', 404], ['kavita', 'get', '/projects/1', 404], ['client', 'get', '/projects/2', 404],
    ['client', 'get', '/projects/1', 200], ['client', 'get', '/projects/1/tasks', 403], ['client', 'get', '/projects/1/messages', 403],
    ['client', 'get', '/projects/1/risks', 403], ['client', 'get', '/users', 403], ['client', 'get', '/meetings', 403],
    ['rahul', 'get', '/projects/1/budget', 403], ['priya', 'get', '/projects/1/budget', 403], ['arjun', 'get', '/projects/1/budget', 200],
    ['rahul', 'get', '/reports/performance', 403], ['priya', 'get', '/reports/budget', 403], ['rahul', 'get', '/activity', 403],
    ['rahul', 'get', '/ai/workload', 403], ['rahul', 'get', '/roles', 403], ['arjun', 'get', '/activity', 403],
    ['rahul', 'delete', '/projects/1', 403], ['priya', 'delete', '/projects/1', 403], ['rahul', 'post', '/projects', 403], ['arjun', 'post', '/projects/5/decision', 403],
  ])('%s %s %s gives %i', async (name, method, url, status) => {
    expect((await as(name)[method](url)).status).toBe(status);
  });
  test('requests without a token are refused', async () => {
    expect((await request(app).get('/api/projects')).status).toBe(401);
  });
  test('a client sees only approved milestones and no internal figures', async () => {
    const { body } = await as('client').get('/projects/1');
    expect(body.milestones.map((m) => m.status)).toEqual(['Approved']);
    ['budget', 'spent', 'overdue_tasks', 'members', 'remaining_hours'].forEach((key) => expect(body).not.toHaveProperty(key));
  });
  test('budget figures are hidden from people without permission', async () => {
    for (const url of ['/projects', '/projects/1', '/dashboard']) expect(JSON.stringify((await as('priya').get(url)).body)).not.toMatch(/"(budget|spent)"/);
    expect((await as('arjun').get('/projects/1')).body.budget).toBe(900000);
  });
});

describe('projects', () => {
  let id;
  test('a project needs approval before it starts', async () => {
    const made = await as('arjun').post('/projects', { project_name: 'Test project', start_date: today(), end_date: addDays(today(), 30), budget: 1000 });
    id = made.body.project_id;
    expect((await as('arjun').patch(`/projects/${id}/status`, { status: 'Active' })).status).toBe(409);
    expect((await as('arjun').post(`/projects/${id}/submit`)).status).toBe(200);
    expect((await as('admin').post(`/projects/${id}/decision`, { approved: false })).status).toBe(422);
    expect((await as('admin').post(`/projects/${id}/decision`, { approved: true })).status).toBe(200);
    expect((await as('arjun').patch(`/projects/${id}/status`, { status: 'Active' })).status).toBe(200);
  });
  test('bad dates and wrong people are refused', async () => {
    expect((await as('arjun').post('/projects', { project_name: 'Bad', start_date: '2026-05-02', end_date: '2026-05-01' })).status).toBe(422);
    expect((await as('arjun').put(`/projects/${id}`, { client_id: 6 })).status).toBe(422);
    expect((await as('arjun').post(`/projects/${id}/members`, { user_id: 13 })).status).toBe(422);
  });
  test('it cannot be completed with open tasks', async () => {
    const task = await as('arjun').post('/tasks', { project_id: id, task_title: 'Only task' });
    expect((await as('arjun').patch(`/projects/${id}/status`, { status: 'Completed' })).status).toBe(409);
    await as('arjun').post(`/tasks/${task.body.task_id}/move`, { status: 'Completed' });
    expect((await as('arjun').patch(`/projects/${id}/status`, { status: 'Completed' })).status).toBe(200);
  });
  test('removing a member unassigns open work only', async () => {
    const done = await idOf('Build order API');
    const open = await idOf('Invoice PDF export');
    expect((await as('arjun').delete('/projects/1/members/6')).status).toBe(204);
    const left = (await query('SELECT task_id FROM task_assignments WHERE user_id = 6')).map((r) => r.task_id);
    expect(left).toContain(done);
    expect(left).not.toContain(open);
    expect((await as('rahul').get('/projects/1')).status).toBe(404);
    await as('arjun').post('/projects/1/members', { user_id: 6 });
  });
  test('milestones are approved by the manager after completion', async () => {
    expect((await as('priya').patch('/projects/1/milestones/2/status', { status: 'Approved' })).status).toBe(403);
    expect((await as('arjun').patch('/projects/1/milestones/3/status', { status: 'Approved' })).status).toBe(409);
    expect((await as('arjun').patch('/projects/1/milestones/2/status', { status: 'Approved' })).status).toBe(200);
    expect((await as('arjun').delete('/projects/1/milestones/4')).status).toBe(404); // Belongs to project 2
  });
});

describe('tasks', () => {
  test('members create tasks for themselves only', async () => {
    expect((await as('rahul').post('/tasks', { project_id: 1, task_title: 'For someone else', assignee_ids: [7] })).status).toBe(403);
    expect((await as('rahul').post('/tasks', { project_id: 1, task_title: 'For me', assignee_ids: [6] })).status).toBe(201);
    expect((await as('rahul').post('/tasks', { project_id: 3, task_title: 'Not my project' })).status).toBe(404);
    expect((await as('arjun').post('/tasks', { project_id: 1, task_title: 'Outsider', assignee_ids: [8] })).status).toBe(422);
  });
  test('review: a member submits, a leader returns it, then approves it', async () => {
    const id = await idOf('For me');
    const move = (name, status) => as(name).post(`/tasks/${id}/move`, { status });
    expect((await move('rahul', 'Completed')).status).toBe(403);
    expect((await move('rahul', 'In Review')).body.task.review_status).toBe('Submitted');
    expect((await as('rahul').post(`/tasks/${id}/review`, { approved: true })).status).toBe(403);
    expect((await as('priya').post(`/tasks/${id}/review`, { approved: false })).status).toBe(422);
    const returned = await as('priya').post(`/tasks/${id}/review`, { approved: false, note: 'Add tests' });
    expect(returned.body).toMatchObject({ status: 'In Progress', review_status: 'Changes Requested', review_note: 'Add tests' });
    await move('rahul', 'In Review');
    const approved = await as('priya').post(`/tasks/${id}/review`, { approved: true });
    expect(approved.body).toMatchObject({ status: 'Completed', review_status: 'Approved', reviewed_by: 4 });
    expect(approved.body.completed_at).toBeTruthy();
    expect((await move('rahul', 'Pending')).status).toBe(403);
  });
  test('a task cannot start before the tasks it waits for', async () => {
    const result = await as('kavita').post(`/tasks/${await idOf('Release checklist')}/move`, { status: 'In Progress' });
    expect(result.status).toBe(409);
    expect(result.body.error).toContain('Regression test suite');
  });
  test('dependencies cannot form a loop', async () => {
    const [first, last] = [await idOf('Baseline forecast'), await idOf('Forecast dashboard')];
    expect((await as('arjun').post(`/tasks/${first}/dependencies`, { depends_on_task_id: last })).status).toBe(409);
    expect((await as('arjun').post(`/tasks/${first}/dependencies`, { depends_on_task_id: first })).status).toBe(409);
    expect((await as('arjun').post(`/tasks/${first}/dependencies`, { depends_on_task_id: 1 })).status).toBe(422);
  });
  test('completing a recurring task creates exactly one new task', async () => {
    const id = await idOf('Weekly data quality check');
    const before = await Task.findByPk(id);
    const { body } = await as('arjun').post(`/tasks/${id}/move`, { status: 'Completed' });
    const next = (await as('arjun').get(`/tasks/${body.next_task_id}`)).body;
    expect(next).toMatchObject({ status: 'Pending', due_date: addDays(before.due_date, 7), actual_hours: 0 });
    expect(next.assignees.map((a) => a.full_name)).toEqual(['Ananya Das']);
    await as('arjun').post(`/tasks/${id}/move`, { status: 'Pending' });
    expect((await as('arjun').post(`/tasks/${id}/move`, { status: 'Completed' })).body.next_task_id).toBeNull();
  });
  test('the board keeps the order after a move', async () => {
    const pending = async () => (await as('kavita').get('/projects/2/tasks')).body.filter((t) => t.status === 'Pending').map((t) => t.task_id);
    const ids = await pending();
    await as('kavita').post(`/tasks/${ids[0]}/move`, { status: 'Pending', position: 2 });
    expect(await pending()).toEqual([ids[1], ids[2], ids[0], ...ids.slice(3)]);
  });
  test('logged time updates the task total', async () => {
    const id = await idOf('Doctor availability rules');
    const before = (await as('rahul').get(`/tasks/${id}`)).body.actual_hours;
    expect((await as('rahul').post(`/tasks/${id}/time`, { hours: 1.5, log_date: addDays(today(), 2) })).status).toBe(422);
    const entry = await as('rahul').post(`/tasks/${id}/time`, { hours: 1.5, log_date: today() });
    expect((await as('rahul').get(`/tasks/${id}`)).body.actual_hours).toBe(before + 1.5);
    await as('rahul').delete(`/tasks/${id}/time/${entry.body.time_log_id}`);
    expect((await as('rahul').get(`/tasks/${id}`)).body.actual_hours).toBe(before);
  });
  test('only one timer runs for each person', async () => {
    const [a, b] = [await idOf('Doctor availability rules'), await idOf('SMS and email reminders')];
    await as('rahul').post(`/tasks/${a}/timer`);
    await as('rahul').post(`/tasks/${b}/timer`);
    expect((await as('rahul').get('/timer')).body.task_id).toBe(b);
    expect((await as('rahul').post('/timer/stop')).status).toBe(200);
    expect((await as('rahul').post('/timer/stop')).status).toBe(409);
  });
  test('a mention notifies the person once', async () => {
    const id = await idOf('Doctor availability rules');
    const count = () => Notification.count({ where: { user_id: 6, type: ['mention', 'comment'] } });
    const before = await count();
    await as('kavita').post(`/tasks/${id}/comments`, { body: 'Please check, @Rahul Sharma' });
    expect(await count()).toBe(before + 1);
  });
  test('ids from another task or project are refused', async () => {
    const subtask = (await query('SELECT subtask_id, task_id FROM subtasks LIMIT 1'))[0];
    expect((await as('arjun').patch(`/tasks/${subtask.task_id + 1}/subtasks/${subtask.subtask_id}`, { is_done: true })).status).toBe(404);
    expect((await as('arjun').get('/tasks/1%20OR%201=1')).status).toBe(404);
  });
});

describe('files', () => {
  const send = (name, content, filename) => request(app).post('/api/projects/1/documents').set('Authorization', `Bearer ${tokens[name]}`).attach('file', Buffer.from(content), filename);
  test('a client sees a file only after it is shared', async () => {
    const { body } = await send('rahul', 'hello', 'résumé notes.txt');
    expect(body.original_name).toBe('résumé notes.txt');
    expect((await as('client').get(`/files/${body.attachment_id}`)).status).toBe(404);
    expect((await as('rahul').patch(`/files/${body.attachment_id}`, { client_visible: true })).status).toBe(403);
    await as('priya').patch(`/files/${body.attachment_id}`, { client_visible: true });
    const file = await as('client').get(`/files/${body.attachment_id}`);
    expect(file.text).toBe('hello');
    expect(file.headers['content-disposition']).toMatch(/^attachment/);
    expect((await as('clinic').get(`/files/${body.attachment_id}`)).status).toBe(404);
    expect((await as('priya').delete(`/files/${body.attachment_id}`)).status).toBe(204);
  });
  test('programs and disguised files are refused', async () => {
    expect((await send('rahul', '<script>', 'page.html')).status).toBe(422);
    expect((await send('rahul', 'MZ program', 'photo.png')).status).toBe(422);
    expect((await send('client', 'hello', 'a.txt')).status).toBe(403);
  });
});

describe('reports, meetings and AI', () => {
  test.each(['performance', 'tasks', 'budget', 'workload', 'productivity', 'risks'])('%s exports to PDF and Excel', async (type) => {
    const get = (format) => as('arjun').get(`/reports/${type}?format=${format}`).buffer(true).parse((res, done) => { const parts = []; res.on('data', (p) => parts.push(p)).on('end', () => done(null, Buffer.concat(parts))); });
    expect((await get('pdf')).body.subarray(0, 5).toString()).toBe('%PDF-');
    expect((await get('xlsx')).body.subarray(0, 2).toString()).toBe('PK');
  });
  test('reports cover only projects the user leads', async () => {
    const names = (await as('priya').get('/reports/performance')).body.rows.map((r) => r.project_name);
    expect(names).toContain('Textile Order Portal');
    expect(names).not.toContain('Clinic Appointment App'); // Priya is an ordinary member there
    expect((await as('arjun').get('/reports/performance?project_id=2')).status).toBe(404);
  });
  test('meeting reminders are sent once', async () => {
    const start = new Date(Date.now() + 10 * 60000);
    const made = await as('kavita').post('/meetings', { title: 'Soon', project_id: 2, start_time: start, end_time: new Date(+start + 60000), participant_ids: [6] });
    expect(made.status).toBe(201);
    expect(await remindMeetings()).toBe(1);
    expect(await remindMeetings()).toBe(0);
    expect((await as('rahul').get('/notifications')).body.items[0].title).toMatch(/^Meeting at .*Soon$/);
    expect((await as('kavita').post('/meetings', { title: 'Wrong', project_id: 2, start_time: start, end_time: start, participant_ids: [6] })).status).toBe(422);
    expect((await as('rahul').delete(`/meetings/${made.body.meeting_id}`)).status).toBe(403);
    expect((await Meeting.findByPk(made.body.meeting_id)).reminder_sent).toBe(true);
  });
  test('people are reminded the day before a deadline', async () => {
    await as('rahul').post('/tasks', { project_id: 1, task_title: 'Due tomorrow', due_date: addDays(today(), 1), assignee_ids: [6] });
    expect((await remindDeadlines()).reminders).toBeGreaterThan(0);
    expect((await as('rahul').get('/notifications')).body.items).toContainEqual(expect.objectContaining({ title: 'Task due tomorrow', body: 'Due tomorrow' }));
    expect((await remindDeadlines()).reminders).toBe(0);
  });
  test('the app explains when the AI service is off', async () => {
    const result = await as('kavita').post('/ai/projects/2/analysis');
    expect(result.status).toBe(503);
    expect(result.body.error).toContain('AI service is not running');
    expect((await as('kavita').get('/ai/status')).body).toEqual({ running: false });
  });
});

describe('real time', () => {
  let server; let url;
  beforeAll((done) => { server = http.createServer(app); sockets.start(server); server.listen(0, () => { url = `http://127.0.0.1:${server.address().port}`; done(); }); });
  afterAll((done) => { server.close(done); server.closeAllConnections(); });
  const connect = (token) => new Promise((resolve, reject) => { const socket = io(url, { auth: { token }, reconnection: false }); socket.on('connect', () => resolve(socket)).on('connect_error', reject); });
  const join = (socket, id) => new Promise((resolve) => { socket.emit('project:join', id, resolve); });

  test('a bad token cannot connect', async () => { await expect(connect('wrong')).rejects.toThrow('unauthorized'); });
  test('messages reach the team and nobody else', async () => {
    const [priya, client, vikram] = await Promise.all(['priya', 'client', 'vikram'].map((n) => connect(tokens[n])));
    expect(await join(priya, 1)).toEqual({ ok: true });
    expect(await join(client, 1)).toEqual({ ok: false });
    expect(await join(vikram, 1)).toEqual({ ok: false });
    const leaked = [];
    [client, vikram].forEach((s) => s.on('message:new', (m) => leaked.push(m)));
    const received = new Promise((resolve) => { priya.on('message:new', resolve); });
    await as('rahul').post('/projects/1/messages', { body: 'Hello team' });
    expect(await received).toMatchObject({ body: 'Hello team', full_name: 'Rahul Sharma' });
    await new Promise((resolve) => { setTimeout(resolve, 150); });
    expect(leaked).toEqual([]);
    [priya, client, vikram].forEach((s) => s.close());
  });
});

test('monthly repeats keep a valid day', () => {
  expect([addMonth('2027-01-31'), addMonth('2026-12-15')]).toEqual(['2027-02-28', '2027-01-15']);
});
