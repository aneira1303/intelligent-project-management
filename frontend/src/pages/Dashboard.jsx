import useApi from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { Loaded, PageTitle } from '../components/ui';
import AdminDashboard from '../dashboards/AdminDashboard';
import ManagerDashboard from '../dashboards/ManagerDashboard';
import LeaderDashboard from '../dashboards/LeaderDashboard';
import EmployeeDashboard from '../dashboards/EmployeeDashboard';
import ClientDashboard from '../dashboards/ClientDashboard';
import Hero from '../dashboards/Hero';
import { describe } from './Activity';

const VIEWS = { Administrator: AdminDashboard, 'Project Manager': ManagerDashboard, 'Team Leader': LeaderDashboard, Employee: EmployeeDashboard, Client: ClientDashboard };

export default function Dashboard() {
  const { user, isClient } = useAuth();
  const query = useApi('/dashboard', { reloadOn: 'tasks' });
  const View = VIEWS[user.role];
  return <><PageTitle>Overview</PageTitle><Loaded query={query}>{(data) => <>{!isClient && <Hero data={data} describe={describe} />}<View data={data} /></>}</Loaded></>;
}
