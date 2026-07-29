import { Navigate, Route, Routes } from 'react-router-dom';
import { WorkflowListPage } from '@/pages/WorkflowListPage';
import { WorkflowEditorPage } from '@/pages/WorkflowEditorPage';

/**
 * Self-contained routing for the Workflows section, mounted from a single
 * `workflows/*` wildcard in `App.tsx` so the app's canonical route set
 * stays minimal. URLs are unchanged: `/workflows` (list) and
 * `/workflows/:id` (editor); links inside the section are route-relative.
 */
export function WorkflowsSection() {
  return (
    <Routes>
      <Route index element={<WorkflowListPage />} />
      <Route path=":id" element={<WorkflowEditorPage />} />
      <Route path="*" element={<Navigate to="/workflows" replace />} />
    </Routes>
  );
}
