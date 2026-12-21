/** Kanban board with drag and drop. Also works with the keyboard: Space lifts a card, arrows move it. */
import { DragDropContext, Draggable, Droppable } from '@hello-pangea/dnd';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import { useWorkspace } from '../context/WorkspaceContext';
import { TASK_STATUSES } from '../utils/options';
import { plural } from '../utils/format';
import { Avatar, Due, Icon, Priority, ProjectTag, Ring } from './look';
import { useOpenTask } from './TaskDrawer';
import { Badge, LabelChip, People } from './ui';

const Count = ({ icon, children, label }) => <span className="inline-flex items-center gap-1" title={label}><Icon name={icon} size={16} /><span className="sr-only">{label}: </span>{children}</span>;

function Card({ task: t, column, next, onNext, showProject }) {
  const { colorOf } = useWorkspace();
  return (
    <>
      <div className="flex w-full flex-wrap gap-1 pr-8 empty:hidden">{showProject && <ProjectTag id={t.project_id} name={t.project_name} />}{Number(t.open_dependencies) > 0 && t.status !== 'Completed' && <Badge tone="warn">Waiting</Badge>}{t.labels.map((l) => <LabelChip key={l.label_id} label={l} />)}</div>
      <p className={`leading-snug font-semibold ${showProject || t.labels.length ? '' : 'pr-8'}`}>{t.task_title}</p>
      {t.subtask_count > 0 && <div className="h-1.5 w-full overflow-hidden rounded-full bg-sunken" title={`${t.subtasks_done} of ${plural(t.subtask_count, 'subtask')} done`}><i className="block h-full rounded-full" style={{ width: `${(t.subtasks_done / t.subtask_count) * 100}%`, background: colorOf(t.project_id) }} /></div>}
      <div className="flex w-full flex-wrap items-center gap-x-2.5 gap-y-1.5 text-sm"><People people={t.assignees} size={30} /><span className="mr-auto"><Due task={t} /></span><Priority level={t.priority} />
        {t.comment_count > 0 && <Count icon="chat" label="Comments">{t.comment_count}</Count>}{t.attachment_count > 0 && <Count icon="file" label="Files">{t.attachment_count}</Count>}</div>
      {next && <button type="button" className="absolute top-2 right-2 grid size-9 place-items-center rounded-[10px] text-muted hover:bg-ink hover:text-panel" aria-label={`Move ${t.task_title} to ${next.name}`} title={`Move to ${next.name}`} onClick={(e) => { e.stopPropagation(); onNext(t, column, next); }}><Icon name="next" size={19} /></button>}
    </>
  );
}

/** Columns of cards. Each column has an id, a name and its tasks. onMove gets the task, both columns and the new position. */
export function Columns({ columns, showProject, canDrag, onMove, onAdd, limits = {} }) {
  const open = useOpenTask();
  const find = (id) => columns.find((c) => String(c.id) === id);
  const drop = ({ source, destination, draggableId }) => {
    if (!destination || (destination.droppableId === source.droppableId && destination.index === source.index)) return;
    const from = find(source.droppableId);
    onMove(from.tasks.find((t) => draggableId === `${from.id}:${t.task_id}`), from, find(destination.droppableId), destination.index);
  };
  return (
    <DragDropContext onDragEnd={drop}>
      <div className="-mx-1 grid snap-x auto-cols-[minmax(15rem,1fr)] grid-flow-col items-start gap-3.5 overflow-x-auto px-1 pb-3 max-sm:auto-cols-[80vw]">
        {columns.map((c, i) => (
          <section key={c.id} className="min-w-0 snap-start rounded-[20px] bg-sunken p-3" aria-label={c.name}>
            <h2 className="flex items-center gap-2.5 px-1.5 pt-1 pb-2.5 text-[17px] font-semibold">{c.head}<span className="truncate">{c.name}</span><small className={`ml-auto text-[15px] font-medium whitespace-nowrap ${limits[c.id] && c.tasks.length >= limits[c.id] ? 'text-danger' : 'text-muted'}`}>{limits[c.id] ? `${c.tasks.length} of ${limits[c.id]}` : `${Math.round(c.tasks.reduce((sum, t) => sum + Number(t.estimated_hours), 0))}h`}</small></h2>
            <Droppable droppableId={String(c.id)}>
              {(area, { isDraggingOver }) => (
                <div ref={area.innerRef} {...area.droppableProps} className={`min-h-16 rounded-[14px] ${isDraggingOver ? 'outline-3 outline-brand-dark' : ''}`}>
                  {c.tasks.map((t, index) => {
                    const free = canDrag(t);
                    return (
                      <Draggable key={t.task_id} draggableId={`${c.id}:${t.task_id}`} index={index} isDragDisabled={!free}>
                        {(drag, { isDragging }) => (
                          <div ref={drag.innerRef} {...drag.draggableProps} {...drag.dragHandleProps} onClick={() => open(t.task_id)} onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && open(t.task_id)}
                            className={`relative mb-2.5 grid justify-items-start gap-2.5 rounded-[14px] bg-panel p-4 transition-shadow hover:shadow-[0_12px_22px_-14px_#000a] ${free ? 'cursor-grab' : 'cursor-pointer'} ${isDragging ? 'shadow-[0_12px_22px_-10px_#000a]' : ''}`}>
                            <Card task={t} column={c} next={free && c.id !== 'none' ? columns[i + 1] : null} onNext={(task, from, to) => onMove(task, from, to, to.tasks.length)} showProject={showProject} />
                          </div>
                        )}
                      </Draggable>
                    );
                  })}
                  {area.placeholder}
                </div>
              )}
            </Droppable>
            {onAdd && c.canAdd !== false && <button type="button" onClick={() => onAdd(c)} className="flex min-h-11.5 w-full items-center justify-center gap-2 rounded-[14px] font-medium hover:bg-panel"><Icon name="plus" />Add task</button>}
          </section>
        ))}
      </div>
    </DragDropContext>
  );
}
const byPosition = (a, b) => a.board_position - b.board_position || a.task_id - b.task_id;
export const statusColumns = (tasks, isLead) => TASK_STATUSES.map((status) => ({ id: status, name: status, head: <Ring status={status} />, tasks: tasks.filter((t) => t.status === status).sort(byPosition), canAdd: isLead || status === 'Pending' }));
export const personHead = (name) => <Avatar name={name} size={26} plain />;

/** The board of one project. The order of the cards is saved. */
export default function Board({ project, query, level, limits }) {
  const { user } = useAuth();
  const { run } = useFeedback();
  const { createTask } = useWorkspace();
  const isLead = ['lead', 'manage'].includes(level);
  const columns = statusColumns(query.data, isLead);
  const move = async (task, from, to, index) => {
    const send = (status, position) => api.post(`/tasks/${task.task_id}/move`, { status, position });
    const target = to.tasks.filter((t) => t.task_id !== task.task_id);
    target.splice(index, 0, task);
    const places = new Map(target.map((t, i) => [t.task_id, i]));
    query.setData((all) => all.map((t) => (places.has(t.task_id) ? { ...t, status: t.task_id === task.task_id ? to.id : t.status, board_position: places.get(t.task_id) } : t)));
    const before = from.tasks.indexOf(task);
    await run(() => send(to.id, index), from.id === to.id ? null : `Moved to ${to.name}.`, async () => { await send(from.id, before); query.reload(); });
    query.reload(); // Puts the card back if the server refused the move.
  };
  const closed = ['Completed', 'Cancelled'].includes(project.status);
  return <Columns columns={columns} limits={limits} canDrag={(t) => isLead || t.assignees.some((a) => a.user_id === user.user_id)} onMove={move} onAdd={closed ? null : (c) => createTask({ projectId: project.project_id, preset: { status: c.id } })} />;
}
