import { Navigate, Route, Routes } from 'react-router';
import { useSession } from './api/session.ts';
import { CaseList } from './case/case-list.tsx';
import { CasePage } from './case/case-page.tsx';
import { Loading } from './components/loading.tsx';
import { Shell } from './components/shell.tsx';
import { ClosedDoor } from './pages/closed-door.tsx';
import { ActivityPage } from './pages/admin/activity.tsx';
import { BanksPage } from './pages/admin/banks.tsx';
import { CostPage } from './pages/admin/cost.tsx';
import { FailuresPage } from './pages/admin/failures.tsx';
import { RulebookPage } from './pages/admin/rulebook.tsx';
import { OverviewPage } from './pages/admin/overview.tsx';
import { NoticesPage } from './pages/bank/notices.tsx';
import { DocumentsPage } from './pages/shared/documents.tsx';
import { FreezesPage } from './pages/bank/freezes.tsx';
import { QuestionsPage } from './pages/shared/questions.tsx';
import { SignIn } from './pages/sign-in.tsx';
import { SignUp } from './pages/sign-up.tsx';

/** Chooses what the signed-in person may open. The server checks the same again on every request. */
export function App() {
  const { person, isPending, error } = useSession();
  if (isPending) return <Loading size="screen">Opening Golden Hour…</Loading>;
  if (error && !person) return <p role="alert" className="p-8">{error.message}</p>;
  if (!person) {
    return (
      <Routes>
        <Route path="/sign-in" element={<SignIn />} />
        <Route path="/sign-up" element={<SignUp />} />
        <Route path="*" element={<Navigate to="/sign-in" replace />} />
      </Routes>
    );
  }
  if (person.access !== 'OPEN') return <ClosedDoor person={person} access={person.access} />;
  return <Shell person={person}>{person.role === 'ADMIN' ? <AdminPages /> : <BankPages />}</Shell>;
}

function AdminPages() {
  return (
    <Routes>
      <Route path="/admin">
        <Route path="overview" element={<OverviewPage />} />
        <Route path="banks" element={<BanksPage />} />
        <Route path="cases" element={<CaseList />} />
        <Route path="cases/:id" element={<CasePage />} />
        <Route path="activity" element={<ActivityPage />} />
        <Route path="failures" element={<FailuresPage />} />
        <Route path="cost" element={<CostPage />} />
        <Route path="questions" element={<QuestionsPage />} />
        <Route path="rulebook" element={<RulebookPage />} />
        <Route path="documents" element={<DocumentsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/admin/overview" replace />} />
    </Routes>
  );
}

function BankPages() {
  return (
    <Routes>
      <Route path="/bank">
        <Route path="cases" element={<CaseList />} />
        <Route path="cases/:id" element={<CasePage />} />
        <Route path="freezes" element={<FreezesPage />} />
        <Route path="questions" element={<QuestionsPage />} />
        <Route path="notices" element={<NoticesPage />} />
        <Route path="documents" element={<DocumentsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/bank/cases" replace />} />
    </Routes>
  );
}
