/** Reacts to what happens to tasks: runs the project's automation rules and calls its webhooks. */
const crypto = require('crypto');
const dns = require('dns');
const https = require('https');
const net = require('net');
const axios = require('axios');
const env = require('../config/env');
const { Automation, Webhook, Project, Label, TaskLabel, Comment, Task, sequelize } = require('../models');
const { decrypt } = require('../utils/security');
const { notify } = require('./notificationService');

const EVENTS = { 'task.created': 'was created', 'task.in_review': 'is ready for review', 'task.completed': 'is completed', 'task.overdue': 'is overdue' };

// Webhooks ------------------------------------------------------------------------
const blocked = new net.BlockList();
[['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]
  .forEach(([address, prefix]) => blocked.addSubnet(address, prefix, 'ipv4'));
[['::', 127], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]].forEach(([address, prefix]) => blocked.addSubnet(address, prefix, 'ipv6'));
const isPrivate = (address) => {
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) return blocked.check(mapped[1], 'ipv4');
  return blocked.check(address, net.isIPv6(address) ? 'ipv6' : 'ipv4') || /^::ffff:/i.test(address);
};
/** Refuses addresses inside the server's own network. Checked at connection time, so changing the DNS answer later does not help. */
const safeLookup = (host, options, done) => dns.lookup(host, { ...options, all: true }, (error, list) => {
  if (error) return done(error);
  if (list.some((a) => isPrivate(a.address))) return done(new Error('This address is not public.'));
  return options.all ? done(null, list) : done(null, list[0].address, list[0].family);
});
const agent = new https.Agent({ lookup: safeLookup });
/** Returns a reason why the address is not allowed, or null. */
function badUrl(value) {
  let url;
  try { url = new URL(value); } catch { return 'Enter a full web address.'; }
  if (url.protocol !== 'https:') return 'The address must start with https://';
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (url.username || (net.isIP(host) && isPrivate(host)) || host === 'localhost') return 'This address is not public.';
  return null;
}

function webhookBody(format, text, data) {
  if (format === 'Slack') return { text: text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') };
  if (format === 'Discord') return { content: text.slice(0, 1900), allowed_mentions: { parse: [] } };
  if (format === 'Teams') {
    return { type: 'message', attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', content: { type: 'AdaptiveCard', version: '1.4', body: [{ type: 'TextBlock', text, wrap: true }] } }] };
  }
  return data;
}
async function callWebhook(hook, text, data) {
  const url = decrypt(hook.url);
  const payload = JSON.stringify(webhookBody(hook.format, text, data));
  const signature = crypto.createHmac('sha256', decrypt(hook.secret)).update(payload).digest('hex');
  let result;
  try {
    const problem = badUrl(url);
    if (problem) throw new Error(problem);
    const response = await axios.post(url, payload, { httpsAgent: agent, proxy: false, maxRedirects: 0, timeout: 8000, maxContentLength: 100000,
      headers: { 'Content-Type': 'application/json', 'X-Signature-256': `sha256=${signature}` } });
    result = `Delivered (${response.status})`;
  } catch (error) {
    result = `Failed: ${error.response ? `answer ${error.response.status}` : error.message}`;
  }
  await hook.update({ last_result: result.slice(0, 300), last_sent_at: new Date() });
  return result;
}
async function sendWebhooks(event, task, actor) {
  const hooks = (await Webhook.findAll({ where: { project_id: task.project_id, is_active: true } })).filter((h) => h.events.includes(event));
  if (!hooks.length) return;
  const project = await Project.findByPk(task.project_id);
  const link = `${env.frontendUrls[0]}/tasks?open=${task.task_id}`;
  const text = `${project.project_name}: T-${task.task_id} ${task.task_title} ${EVENTS[event]}${actor ? ` (${actor.full_name})` : ''}. ${link}`;
  const data = { event, project: project.project_name, task: { id: task.task_id, title: task.task_title, status: task.status, priority: task.priority, due_date: task.due_date }, by: actor?.full_name || null, link, sent_at: new Date() };
  await Promise.all(hooks.map((hook) => callWebhook(hook, text, data)));
}

// Automation rules -------------------------------------------------------------------
const actions = {
  async set_priority(rule, task, taskService) {
    await taskService.recordHistory(task, { priority: task.priority }, { priority: rule.action_value }, { source: 'Automation' });
    const was = task.priority;
    await task.update({ priority: rule.action_value });
    await taskService.tellChanges(task, { priority: was }, { priority: rule.action_value }, null);
  },
  async add_label(rule, task, taskService) {
    const label = await Label.findOne({ where: { project_id: task.project_id, label_id: Number(rule.action_value) } });
    if (!label) return;
    const [, isNew] = await TaskLabel.findOrCreate({ where: { task_id: task.task_id, label_id: label.label_id } });
    if (isNew) await taskService.recordHistory(task, { labels: null }, { labels: `${label.name} added` }, { source: 'Automation' });
  },
  async assign(rule, task, taskService) {
    const people = [...new Set([...await taskService.assigneeIds(task.task_id), Number(rule.action_value)])];
    let added = [];
    await sequelize.transaction(async (transaction) => { added = await taskService.setAssignees(task, people, transaction); });
    await taskService.tellAssigned(task, added);
  },
  async comment(rule, task) {
    const project = await Project.findByPk(task.project_id);
    if (project.manager_id) await Comment.create({ task_id: task.task_id, user_id: project.manager_id, body: `${rule.action_value}\n\n(Added by the rule "${rule.name}")` });
  },
  async notify_manager(rule, task) {
    const project = await Project.findByPk(task.project_id);
    await notify([project.manager_id], { type: 'automation', title: rule.action_value.slice(0, 200), body: task.task_title, link: `/tasks?open=${task.task_id}` });
  },
};
/** What a rule does never starts another rule, so rules cannot run in circles. */
async function runRules(event, task) {
  const taskService = require('./taskService');
  const rules = await Automation.findAll({ where: { project_id: task.project_id, trigger_event: event, is_active: true }, order: ['automation_id'] });
  for (const rule of rules) {
    if (rule.condition_priority && rule.condition_priority !== task.priority) continue;
    try {
      await actions[rule.action](rule, task, taskService);
      await rule.increment('run_count');
      await rule.update({ last_run_at: new Date() });
    } catch (error) { console.error(`Automation ${rule.automation_id}: ${error.message}`); }
  }
  if (rules.length) taskService.changed(task);
}

async function publish(event, task, actor = null) {
  await runRules(event, task);
  const fresh = await Task.findByPk(task.task_id);
  // Not awaited: a slow receiver must not slow down the person who moved the task.
  if (fresh) sendWebhooks(event, fresh, actor).catch((error) => console.error('Webhooks:', error.message));
}

module.exports = { EVENTS, publish, runForOverdue: (task) => publish('task.overdue', task), callWebhook, badUrl, isPrivate, safeLookup, webhookBody };
