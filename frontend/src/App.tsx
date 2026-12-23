import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { ProtectedRoute } from "./components/auth/ProtectedRoute";
import { AppLayout } from "./components/layout/AppLayout";
import { AuthProvider } from "./contexts/AuthContext";
import { ToastProvider } from "./contexts/ToastContext";
import { useBackendHealth } from "./hooks/useBackendHealth";
import { AboutPage } from "./pages/AboutPage";
import { AgentPage } from "./pages/AgentPage";
import { CandidateReviewPage } from "./pages/CandidateReviewPage";
import { DashboardPage } from "./pages/DashboardPage";
import { ForgotPasswordPage } from "./pages/ForgotPasswordPage";
import { IntegrationsPage } from "./pages/IntegrationsPage";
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
  const layoutProps = {
    connectionState: backend.connectionState,
    version: backend.health?.version ?? null,
    demoMode: Boolean(backend.health?.demo_mode),
  };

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
            <AppLayout {...layoutProps}>
              <DashboardPage backend={backend} />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/projects"
        element={
          <ProtectedRoute>
            <AppLayout {...layoutProps}>
              <ProjectsPage />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/projects/:projectId"
        element={
          <ProtectedRoute>
            <AppLayout {...layoutProps}>
              <ProjectDetailPage />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/projects/:projectId/repository"
        element={
          <ProtectedRoute>
            <AppLayout {...layoutProps}>
              <RepositoryExplorerPage />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/projects/:projectId/pull-requests"
        element={
          <ProtectedRoute>
            <AppLayout {...layoutProps}>
              <PullRequestIntelligencePage />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/memories"
        element={
          <ProtectedRoute>
            <AppLayout {...layoutProps}>
              <MemoriesPage />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/inbox"
        element={
          <ProtectedRoute>
            <AppLayout {...layoutProps}>
              <KnowledgeInboxPage />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/inbox/:candidateId"
        element={
          <ProtectedRoute>
            <AppLayout {...layoutProps}>
              <CandidateReviewPage />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/search"
        element={
          <ProtectedRoute>
            <AppLayout {...layoutProps}>
              <SearchPage />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/agent"
        element={
          <ProtectedRoute>
            <AppLayout {...layoutProps}>
              <AgentPage />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/integrations"
        element={
          <ProtectedRoute>
            <AppLayout {...layoutProps}>
              <IntegrationsPage backend={backend} />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/about"
        element={
          <ProtectedRoute>
            <AppLayout {...layoutProps}>
              <AboutPage version={backend.health?.version ?? null} />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/profile"
        element={
          <ProtectedRoute>
            <AppLayout {...layoutProps}>
              <ProfilePage />
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings"
        element={
          <ProtectedRoute>
            <AppLayout {...layoutProps}>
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
