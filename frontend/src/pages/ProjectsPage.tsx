import { FolderGit2 } from "lucide-react";
import { PageHeader } from "../components/ui/PageHeader";
import { PlaceholderPanel } from "../components/ui/PlaceholderPanel";
import { StatusBadge } from "../components/ui/StatusBadge";

export function ProjectsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Projects"
        description="Workspace registry for repositories, services, and isolated engineering memory scopes."
        badge={<StatusBadge variant="neutral">Placeholder View</StatusBadge>}
      />

      <PlaceholderPanel
        icon={FolderGit2}
        title="Project Management Pending Phase 2"
        phaseLabel="Not Yet Implemented"
        description="The SQLite projects table and relational schema are ready, including future repository and Hindsight memory bank identifiers. Interactive project creation and GitHub repository linking will be added in upcoming phases."
        plannedCapabilities={[
          "Create and archive engineering projects",
          "Connect GitHub repositories and default branches",
          "Map projects to dedicated Hindsight memory banks",
          "Inspect project-level memory counts and verification status",
        ]}
      />
    </div>
  );
}
