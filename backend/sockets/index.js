/** Real-time layer. Each user has a room, and each project has a room for its internal team. */
const { Server } = require('socket.io');
const env = require('../config/env');
const { userFromToken } = require('../services/tokenService');
const { requireProject } = require('../services/accessService');

let io = null;

function start(httpServer) {
  io = new Server(httpServer, { cors: { origin: env.frontendUrls, credentials: true } });
  io.use(async (socket, next) => {
    const user = await userFromToken(socket.handshake.auth?.token || '').catch(() => null);
    if (!user) return next(new Error('unauthorized'));
    socket.data.user = user;
    return next();
  });
  io.on('connection', (socket) => {
    const { user } = socket.data;
    socket.join([`user:${user.user_id}`, `session:${user.sessionId}`]);
    const present = new Set();
    const leave = (id) => { if (present.delete(id)) { socket.leave(`project:${id}`); showPresence(id); } };
    socket.on('project:join', async (projectId, reply) => {
      const id = Number(projectId);
      try {
        await requireProject(user, id, 'member');
        socket.join(`project:${id}`);
        present.add(id);
        if (typeof reply === 'function') reply({ ok: true });
        showPresence(id);
      } catch {
        if (typeof reply === 'function') reply({ ok: false });
      }
    });
    socket.on('project:leave', (projectId) => leave(Number(projectId)));
    // Only people who joined the room can say that they are typing in it.
    socket.on('chat:typing', (projectId) => {
      const room = `project:${Number(projectId)}`;
      if (socket.rooms.has(room)) socket.to(room).emit('chat:typing', { project_id: Number(projectId), user_id: user.user_id, full_name: user.full_name });
    });
    socket.on('disconnect', () => present.forEach((id) => showPresence(id)));
  });
  return io;
}

/** Tells a project's room who has it open right now. */
async function showPresence(projectId) {
  const open = await io.in(`project:${projectId}`).fetchSockets();
  const people = new Map(open.map((s) => [s.data.user.user_id, s.data.user.full_name]));
  io.to(`project:${projectId}`).emit('presence', { project_id: projectId, people: [...people].map(([user_id, full_name]) => ({ user_id, full_name })) });
}

const toUser = (userId, event, data) => io?.to(`user:${userId}`).emit(event, data);
const toProject = (projectId, event, data) => io?.to(`project:${projectId}`).emit(event, data);
const removeFromProject = (userId, projectId) => io?.in(`user:${userId}`).socketsLeave(`project:${projectId}`);
const disconnectUser = (userId) => io?.in(`user:${userId}`).disconnectSockets(true);

const disconnectSession = (sessionId) => io?.in(`session:${sessionId}`).disconnectSockets(true);

module.exports = { disconnectSession, start, toUser, toProject, removeFromProject, disconnectUser };
