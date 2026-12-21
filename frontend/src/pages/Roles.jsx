import { api } from '../services/api';
import useApi from '../hooks/useApi';
import { useFeedback } from '../context/FeedbackContext';
import { Loaded, PageHeader } from '../components/ui';

export default function Roles() {
  const query = useApi('/roles');
  const { run } = useFeedback();
  const toggle = async (role, key, on) => { await run(() => api.put(`/roles/${role.role_id}/permissions`, { permissions: on ? [...role.permissions, key] : role.permissions.filter((p) => p !== key) }), `${role.role_name} updated.`); query.reload(); };
  return (
    <>
      <PageHeader title="Roles" text="Choose what each role can do. Changes apply at once. What people can do inside a project also depends on their part in it." />
      <div className="card overflow-x-auto"><Loaded query={query}>{({ roles, permissions }) => (
        <table className="w-full"><thead><tr><th scope="col" className="table-head">Permission</th>{roles.map((r) => <th key={r.role_id} scope="col" className="table-head text-center!">{r.role_name}</th>)}</tr></thead>
          <tbody>{permissions.map((p) => <tr key={p.permission_key}><th scope="row" className="table-cell min-w-64 text-left font-normal">{p.description}</th>{roles.map((r) => <td key={r.role_id} className="table-cell text-center"><input type="checkbox" className="check" aria-label={`${r.role_name}: ${p.description}`} disabled={r.role_name === 'Client'} checked={r.permissions.includes(p.permission_key)} onChange={(e) => toggle(r, p.permission_key, e.target.checked)} /></td>)}</tr>)}</tbody></table>)}</Loaded></div>
    </>
  );
}
