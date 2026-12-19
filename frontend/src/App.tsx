import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { ProtectedRoute } from "./components/auth/ProtectedRoute";
import { AppLayout } from "./components/layout/AppLayout";
import { AuthProvider } from "./contexts/AuthContext";
import { ToastProvider } from "./contexts/ToastContext";
import { useBackendHealth } from "./hooks/useBackendHealth";
import { AgentPage } from "./pages/AgentPage";
import { CandidateReviewPage } from "./pages/CandidateReviewPage";
import { DashboardPage } from "./pages/DashboardPage";
import { ForgotPasswordPage } from "./pages/ForgotPasswordPage";
import { KnowledgeInboxPage } from "./pages/KnowledgeInboxPage";
import { LoginPage } from "./pages/LoginPage";
import { MemoriesPage } from "./pages/MemoriesPage";
import { ProfilePage } from "./pages/ProfilePage";
import { ProjectDetailPage } from "./pages/ProjectDetailPage";
import { ProjectsPage } from "./pages/ProjectsPage";
import { PullRequestIntelligencePage } from "./pages/PullRequestIntelligencePage";
import { RegisterPage } from "./pages/RegisterPage";
import { RepositoryExplorerPage } from "./pages/RepositoryExplorerPage";
import { ResetPasswordPage } from "./pages/ResetPasswordPage";
import { SearchPage } from "./pages/SearchPage";
import { SettingsPage } from "./pages/SettingsPage";

function AppRoutes() {
  const backend = useBackendHealth();

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />

      <Route
        path="/"
        element={
          <ProtectedRoute>
            <AppLayout connectionState={backend.connectionState} demoMode={Boolean(backend.health?.demo_mode)}>
              <DashboardPage backend={backend} />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/projects"
        element={
          <ProtectedRoute>
            <AppLayout connectionState={backend.connectionState} demoMode={Boolean(backend.health?.demo_mode)}>
              <ProjectsPage />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/projects/:projectId"
        element={
          <ProtectedRoute>
            <AppLayout connectionState={backend.connectionState} demoMode={Boolean(backend.health?.demo_mode)}>
              <ProjectDetailPage />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/projects/:projectId/repository"
        element={
          <ProtectedRoute>
            <AppLayout connectionState={backend.connectionState} demoMode={Boolean(backend.health?.demo_mode)}>
              <RepositoryExplorerPage />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/projects/:projectId/pull-requests"
        element={
          <ProtectedRoute>
            <AppLayout connectionState={backend.connectionState} demoMode={Boolean(backend.health?.demo_mode)}>
              <PullRequestIntelligencePage />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/memories"
        element={
          <ProtectedRoute>
            <AppLayout connectionState={backend.connectionState} demoMode={Boolean(backend.health?.demo_mode)}>
              <MemoriesPage />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/inbox"
        element={
          <ProtectedRoute>
            <AppLayout connectionState={backend.connectionState} demoMode={Boolean(backend.health?.demo_mode)}>
              <KnowledgeInboxPage />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/inbox/:candidateId"
        element={
          <ProtectedRoute>
            <AppLayout connectionState={backend.connectionState} demoMode={Boolean(backend.health?.demo_mode)}>
              <CandidateReviewPage />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/search"
        element={
          <ProtectedRoute>
            <AppLayout connectionState={backend.connectionState} demoMode={Boolean(backend.health?.demo_mode)}>
              <SearchPage />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/agent"
        element={
          <ProtectedRoute>
            <AppLayout connectionState={backend.connectionState} demoMode={Boolean(backend.health?.demo_mode)}>
              <AgentPage />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/profile"
        element={
          <ProtectedRoute>
            <AppLayout connectionState={backend.connectionState} demoMode={Boolean(backend.health?.demo_mode)}>
              <ProfilePage />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings"
        element={
          <ProtectedRoute>
            <AppLayout connectionState={backend.connectionState} demoMode={Boolean(backend.health?.demo_mode)}>
              <SettingsPage backend={backend} />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}

export default App;
