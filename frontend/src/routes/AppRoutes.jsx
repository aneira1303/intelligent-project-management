import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Empty, Loading } from '../components/ui';
import AppLayout from '../layouts/AppLayout';
import { AcceptInvite, ForgotPassword, Login, Register, ResetPassword, VerifyEmail } from '../pages/AuthPages';

const Dashboard = lazy(() => import('../pages/Dashboard'));
const Projects = lazy(() => import('../pages/Projects'));
const ProjectDetail = lazy(() => import('../pages/ProjectDetail'));
const Tasks = lazy(() => import('../pages/Tasks'));
const Approvals = lazy(() => import('../pages/Approvals'));
const Meetings = lazy(() => import('../pages/Meetings'));
const Announcements = lazy(() => import('../pages/Announcements'));
const Assistant = lazy(() => import('../pages/Assistant'));
const AiAnalytics = lazy(() => import('../pages/AiAnalytics'));
const Reports = lazy(() => import('../pages/Reports'));
const Users = lazy(() => import('../pages/Users'));
const Roles = lazy(() => import('../pages/Roles'));
const Activity = lazy(() => import('../pages/Activity'));
const Profile = lazy(() => import('../pages/Profile'));
const Calendar = lazy(() => import('../pages/Calendar'));
const TimeLeave = lazy(() => import('../pages/TimeLeave'));
const Goals = lazy(() => import('../pages/Goals'));
const Board = lazy(() => import('../pages/Board'));
const Timeline = lazy(() => import('../pages/Timeline'));
const Team = lazy(() => import('../pages/Team'));
const Emails = lazy(() => import('../pages/Emails'));

/** Hides pages the user may not open. The server checks every request as well. */
function Allow({ when, children }) {
  return when ? children : <div className="card"><Empty>You do not have permission to open this page.</Empty></div>;
}

export default function AppRoutes() {
  const { user, can, isClient } = useAuth();
  const location = useLocation();
  if (user === undefined) return <Loading />;
  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<Login />} /><Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} /><Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/verify-email" element={<VerifyEmail />} /><Route path="/accept-invite" element={<AcceptInvite />} />
        <Route path="*" element={<Navigate to="/login" replace state={{ from: location.pathname + location.search }} />} />
      </Routes>
    );
  }
  const staff = !isClient;
  const page = (when, element) => <Allow when={when}>{element}</Allow>;
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route path="/reset-password" element={<ResetPassword />} /><Route path="/verify-email" element={<VerifyEmail />} /><Route path="/accept-invite" element={<AcceptInvite />} />
        <Route element={<AppLayout />}>
          <Route index element={<Dashboard />} />
          <Route path="projects" element={<Projects />} /><Route path="projects/:id" element={<ProjectDetail />} />
          <Route path="tasks" element={page(staff, <Tasks />)} /><Route path="approvals" element={page(staff, <Approvals />)} />
          <Route path="meetings" element={page(staff, <Meetings />)} /><Route path="announcements" element={<Announcements />} />
          <Route path="assistant" element={page(staff && can('ai.use'), <Assistant />)} /><Route path="ai-analytics" element={page(can('ai.insights'), <AiAnalytics />)} />
          <Route path="reports" element={page(can('reports.view'), <Reports />)} /><Route path="users" element={page(can('users.manage'), <Users />)} />
          <Route path="roles" element={page(can('roles.manage') && can('users.manage'), <Roles />)} /><Route path="activity" element={page(can('activity.view'), <Activity />)} />
          <Route path="board" element={page(staff, <Board />)} /><Route path="timeline" element={page(staff, <Timeline />)} /><Route path="team" element={page(can('ai.insights'), <Team />)} />
          <Route path="calendar" element={page(staff, <Calendar />)} /><Route path="time" element={page(staff, <TimeLeave />)} /><Route path="goals" element={page(staff, <Goals />)} /><Route path="emails" element={page(can('emails.manage'), <Emails />)} />
          <Route path="profile" element={<Profile />} />
          <Route path="login" element={<Navigate to={location.state?.from || '/'} replace />} /><Route path="register" element={<Navigate to="/" replace />} />
          <Route path="*" element={<div className="card"><Empty>This page does not exist.</Empty></div>} />
        </Route>
      </Routes>
    </Suspense>
  );
}
