/** Real-time connection, and a small event bus that tells open pages to reload. */
import { io } from 'socket.io-client';
import { SOCKET_URL, getToken, refreshSession } from './api';

let socket = null;
const rooms = new Map();
const listeners = new Map();

export function on(event, handler) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(handler);
  return () => listeners.get(event).delete(handler);
}
export const emit = (event, data) => listeners.get(event)?.forEach((handler) => handler(data));

export function connect() {
  disconnect();
  socket = io(SOCKET_URL || undefined, { auth: (send) => send({ token: getToken() }) });
  socket.on('connect', () => rooms.forEach((count, id) => socket.emit('project:join', id)));
  socket.on('connect_error', async (error) => {
    if (error.message !== 'unauthorized') return;
    try { await refreshSession(); socket?.connect(); } catch { /* Signed out. The next API call shows the login page. */ }
  });
  socket.on('notification', (data) => emit('notification', data));
  socket.on('message:new', (data) => emit('message', data));
  socket.on('presence', (data) => emit('presence', data));
  socket.on('chat:typing', (data) => emit('typing', data));
  socket.on('task:changed', (data) => emit('tasks', data));
}
export function disconnect() {
  socket?.disconnect();
  socket = null;
}

export const sayTyping = (projectId) => socket?.emit('chat:typing', projectId);

/** Joins a project's room. Counts the callers, so one component leaving does not affect another. */
export function joinProject(id) {
  rooms.set(id, (rooms.get(id) || 0) + 1);
  if (rooms.get(id) === 1) socket?.emit('project:join', id);
  return () => {
    rooms.set(id, rooms.get(id) - 1);
    if (rooms.get(id) === 0) { rooms.delete(id); socket?.emit('project:leave', id); }
  };
}
