import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppLayout } from "./components/layout/AppLayout";
import { useBackendHealth } from "./hooks/useBackendHealth";
import { DashboardPage } from "./pages/DashboardPage";
import { MemoriesPage } from "./pages/MemoriesPage";
import { ProjectsPage } from "./pages/ProjectsPage";
import { SearchPage } from "./pages/SearchPage";
import { SettingsPage } from "./pages/SettingsPage";

export function App() {
  const backend = useBackendHealth();

  return (
    <BrowserRouter>
      <AppLayout connectionState={backend.connectionState}>
        <Routes>
          <Route path="/" element={<DashboardPage backend={backend} />} />
          <Route path="/projects" element={<ProjectsPage />} />
          <Route path="/memories" element={<MemoriesPage />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppLayout>
    </BrowserRouter>
  );
}

export default App;
