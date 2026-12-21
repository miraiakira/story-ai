'use client';

import type { Project } from '@storyforge/ai/schemas';
import Link from 'next/link';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control';
import { Button } from './ui/controls';

export const workspaceAreas = [
  { label: '一键成稿', value: 'draft', icon: 'spark' },
  { label: '故事提案', value: 'story', icon: 'document' },
  { label: '小说大纲', value: 'outline', icon: 'list' },
  { label: '小说正文', value: 'chapter', icon: 'lines' },
  { label: '整稿阅读', value: 'manuscript', icon: 'book' },
] as const;

export type Area = (typeof workspaceAreas)[number]['value'];

export function WorkspaceIcon({
  name,
}: {
  name:
    (typeof workspaceAreas)[number]['icon'] | 'library' | 'sidebar' | 'plus';
}) {
  return <span className="studio-icon" data-icon={name} aria-hidden="true" />;
}

export function WorkspaceNavigation({
  projects,
  projectId,
  area,
  busy,
  onLibrary,
  onCreate,
  onProject,
  onArea,
}: {
  projects: Project[];
  projectId: string | null;
  area: Area;
  busy: boolean;
  onLibrary: () => void;
  onCreate: () => void;
  onProject: (id: string) => void;
  onArea: (area: Area) => void;
}) {
  return (
    <div className="studio-sidebar-nav">
      <Link href="/" className="studio-nav-row">
        <WorkspaceIcon name="document" />
        剧本改编
      </Link>
      <Button
        data-variant="plain"
        className="studio-nav-row studio-library-link"
        aria-current={projectId === null ? 'page' : undefined}
        disabled={busy}
        onClick={onLibrary}
      >
        <WorkspaceIcon name="library" />
        作品库
      </Button>

      <div className="studio-sidebar-section">
        <div className="studio-sidebar-heading">
          <h2>我的作品</h2>
          <Button
            data-variant="plain"
            className="studio-icon-button"
            aria-label="新建作品"
            title="新建作品"
            disabled={busy}
            onClick={onCreate}
          >
            <WorkspaceIcon name="plus" />
          </Button>
        </div>
        <nav className="studio-projects" aria-label="作品列表">
          {projects.map(({ id, title }) => (
            <Button
              data-variant="plain"
              key={id}
              aria-pressed={projectId === id}
              disabled={busy}
              onClick={() => onProject(id)}
              className="studio-nav-row studio-project"
            >
              <WorkspaceIcon name="document" />
              <span className="truncate" title={title}>
                {title}
              </span>
            </Button>
          ))}
        </nav>
      </div>

      {projectId !== null && (
        <div className="studio-sidebar-section">
          <div className="studio-sidebar-heading">
            <h2>创作流程</h2>
          </div>
          <SegmentedControl<Area>
            className="studio-workflow"
            aria-label="创作工作区"
            orientation="vertical"
            value={area}
            disabled={busy}
            onValueChange={(value) => {
              if (value !== null) onArea(value);
            }}
          >
            {workspaceAreas.map(({ label, value, icon }) => (
              <SegmentedControlItem
                className="studio-nav-row"
                key={value}
                value={value}
              >
                <WorkspaceIcon name={icon} />
                {label}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </div>
      )}
    </div>
  );
}
