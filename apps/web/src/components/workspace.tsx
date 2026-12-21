'use client';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
} from '@ui-sdk/react/drawer';
import { Button } from './ui/controls';
import { InlineAlert, WorkspaceLoading } from './ui/presentation';
import { toast } from '@ui-sdk/react/toast';
import { z } from 'zod';
import type { ChapterIdentity } from '@storyforge/ai/chapter-schemas';
import type { ManuscriptSelection } from '@storyforge/ai/manuscript-schemas';
import {
  ProjectSchema,
  type Project,
  type ProjectInput,
} from '@storyforge/ai/schemas';
import { api, errorMessage } from './api';
import { ProjectDialog } from '../features/projects/project-dialog';
import { ProjectLibrary } from '../features/projects/project-library';
import { StoryWorkspace } from '../features/story-proposals/story-workspace';
import { OutlineWorkspace } from '../features/novel-outlines/outline-workspace';
import { ChapterWorkspace } from '../features/chapters/chapter-workspace';
import { ManuscriptWorkspace } from '../features/manuscript/manuscript-workspace';
import { DraftWorkspace } from '../features/manuscript/draft-workspace';
import {
  cleanStatus,
  confirmDiscard,
  type WorkspaceStatus,
} from '../features/workspace-status';
import {
  WorkspaceIcon,
  WorkspaceNavigation,
  workspaceAreas,
  type Area,
} from './workspace-navigation';

export function Workspace() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [project, setProject] = useState<Project | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [area, setArea] = useState<Area>('draft');
  const [session, setSession] = useState(0);
  const [navigationOpen, setNavigationOpen] = useState(false);
  const contentScroll = useRef<HTMLDivElement>(null);
  const confirmingNavigation = useRef(false);
  const [chapterDestination, setChapterDestination] =
    useState<ChapterIdentity | null>(null);
  const [manuscriptDestination, setManuscriptDestination] =
    useState<ManuscriptSelection | null>(null);
  const sessionRef = useRef(0);
  const [status, setStatus] = useState<WorkspaceStatus>(cleanStatus);
  const [loading, setLoading] = useState(false);
  const [readError, setReadError] = useState('');
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [projectDialog, setProjectDialog] = useState<'create' | 'edit' | null>(
    null,
  );
  const [projectSaving, setProjectSaving] = useState(false);
  const projectSaveLock = useRef(false);
  const listEpoch = useRef(0);
  const projectEpoch = useRef(0);
  const busy = loading || projectSaving || (project !== null && status.busy);
  useLayoutEffect(() => {
    if (contentScroll.current) contentScroll.current.scrollTop = 0;
  }, [session]);
  const refreshList = useCallback(() => {
    const token = ++listEpoch.current;
    return api('/api/projects', z.array(ProjectSchema))
      .then((rows) => {
        if (token === listEpoch.current) {
          setProjects(rows);
          setListError('');
        }
      })
      .catch((error: unknown) => {
        if (token === listEpoch.current) setListError(errorMessage(error));
      })
      .finally(() => {
        if (token === listEpoch.current) setListLoading(false);
      });
  }, []);
  useEffect(() => {
    void refreshList();
  }, [refreshList]);
  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => {
      if (status.dirty) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [status.dirty]);
  const reportStatus = useCallback(
    (reportedSession: number, next: WorkspaceStatus) => {
      if (reportedSession !== sessionRef.current) return;
      setStatus((previous) =>
        previous.dirty === next.dirty &&
        previous.busy === next.busy &&
        previous.label === next.label
          ? previous
          : next,
      );
    },
    [],
  );
  const onSaved = useCallback(() => {
    void refreshList();
  }, [refreshList]);
  const newSession = () => {
    const next = ++sessionRef.current;
    setSession(next);
    setStatus(cleanStatus);
  };
  const load = async (id: string) => {
    const token = ++projectEpoch.current;
    newSession();
    setChapterDestination(null);
    setManuscriptDestination(null);
    setActiveId(id);
    setProject(null);
    setLoading(true);
    setReadError('');
    try {
      const next = await api(`/api/projects/${id}`, ProjectSchema);
      if (token === projectEpoch.current) setProject(next);
    } catch (error) {
      if (token === projectEpoch.current) setReadError(errorMessage(error));
    } finally {
      if (token === projectEpoch.current) setLoading(false);
    }
  };
  const allowNavigation = async () => {
    if (busy || confirmingNavigation.current) return false;
    if (!status.dirty) return true;
    confirmingNavigation.current = true;
    try {
      return await confirmDiscard(true);
    } finally {
      confirmingNavigation.current = false;
    }
  };
  const openLibrary = async () => {
    if (activeId !== null) {
      if (!(await allowNavigation())) return;
      ++projectEpoch.current;
      newSession();
      setActiveId(null);
      setProject(null);
      setArea('draft');
      setReadError('');
      setChapterDestination(null);
      setManuscriptDestination(null);
    }
    setNavigationOpen(false);
  };
  const switchProject = async (id: string) => {
    if (activeId === id) {
      setNavigationOpen(false);
    } else if (await allowNavigation()) {
      setNavigationOpen(false);
      await load(id);
    }
  };
  const switchArea = async (
    next: Area,
    destination: ChapterIdentity | null = null,
  ) => {
    if (next === area) {
      setNavigationOpen(false);
    } else if (await allowNavigation()) {
      setNavigationOpen(false);
      newSession();
      setChapterDestination(destination);
      setManuscriptDestination(null);
      setArea(next);
    }
  };
  const openDraftResult = (selection: ManuscriptSelection) => {
    if (session !== sessionRef.current || selection.projectId !== project?.id)
      return;
    newSession();
    setChapterDestination(null);
    setManuscriptDestination(selection);
    setArea('manuscript');
  };
  const saveProject = async (values: ProjectInput) => {
    if (projectSaveLock.current) return;
    projectSaveLock.current = true;
    try {
      if (projectDialog === 'create' && !(await confirmDiscard(status.dirty)))
        return;
      setProjectSaving(true);
      const result = await api(
        projectDialog === 'edit'
          ? `/api/projects/${activeId}`
          : '/api/projects',
        ProjectSchema,
        {
          method: projectDialog === 'edit' ? 'PATCH' : 'POST',
          body: JSON.stringify(values),
        },
      );
      if (projectDialog === 'edit') setProject(result);
      else {
        newSession();
        setActiveId(result.id);
        setProject(result);
        setArea('draft');
        setReadError('');
        setChapterDestination(null);
        setManuscriptDestination(null);
      }
      setProjectDialog(null);
      onSaved();
      toast.success('作品已保存');
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      projectSaveLock.current = false;
      setProjectSaving(false);
    }
  };
  const childProps = {
    projectId: project?.id ?? '',
    session,
    reportStatus,
    onSaved,
  };
  const displayProject = project ?? projects.find(({ id }) => id === activeId);
  const currentArea = workspaceAreas.find(({ value }) => value === area);
  const createProject = () => {
    setNavigationOpen(false);
    setProjectDialog('create');
  };
  const sidebar = (
    <WorkspaceNavigation
      projects={projects}
      projectId={activeId}
      area={area}
      busy={busy}
      onLibrary={() => void openLibrary()}
      onCreate={createProject}
      onProject={(id) => void switchProject(id)}
      onArea={(next) => void switchArea(next)}
    />
  );

  return (
    <Drawer open={navigationOpen} onOpenChange={setNavigationOpen} side="start">
      <div className="studio studio-shell">
        <aside className="studio-sidebar" aria-label="工作台导航">
          <div className="studio-brand">
            <span className="studio-mark" aria-hidden="true">
              S
            </span>
            <span>StoryForge</span>
          </div>
          {sidebar}
        </aside>

        <main className="studio-main">
          <header className="studio-topbar">
            <div className="studio-breadcrumb">
              <DrawerTrigger
                className="studio-icon-button studio-mobile-trigger"
                aria-label="打开导航"
              >
                <WorkspaceIcon name="sidebar" />
              </DrawerTrigger>
              {activeId === null ? (
                <span className="studio-breadcrumb-current">
                  <WorkspaceIcon name="library" /> 作品库
                </span>
              ) : (
                <>
                  <Button
                    data-variant="plain"
                    className="studio-breadcrumb-home"
                    aria-label="返回作品库"
                    disabled={busy}
                    onClick={() => void openLibrary()}
                  >
                    <WorkspaceIcon name="library" /> 作品库
                  </Button>
                  <span className="studio-breadcrumb-slash" aria-hidden="true">
                    /
                  </span>
                  <span className="studio-breadcrumb-project truncate">
                    {displayProject?.title ?? '作品'}
                  </span>
                  <span className="studio-breadcrumb-slash" aria-hidden="true">
                    /
                  </span>
                  <span
                    className="studio-breadcrumb-current"
                    aria-current="page"
                  >
                    {currentArea?.label}
                  </span>
                </>
              )}
            </div>
            {activeId !== null && (
              <div className="studio-topbar-actions">
                <span
                  className="studio-status studio-topbar-status"
                  data-dirty={status.dirty}
                  role="status"
                  title={status.label}
                >
                  <span className="truncate">{status.label}</span>
                </span>
                <Button
                  data-variant="text"
                  data-size="small"
                  disabled={busy || !project}
                  onClick={() => setProjectDialog('edit')}
                >
                  编辑作品信息
                </Button>
              </div>
            )}
          </header>

          <div ref={contentScroll} className="studio-scroll">
            {activeId === null ? (
              <ProjectLibrary
                projects={projects}
                loading={listLoading}
                error={listError}
                onCreate={createProject}
                onProject={(id) => void switchProject(id)}
                onRetry={onSaved}
              />
            ) : (
              <div className="studio-content" data-area={area}>
                <header className="studio-project-header">
                  <span className="studio-project-icon studio-page-icon">
                    <WorkspaceIcon name="document" />
                  </span>
                  <h1>{displayProject?.title ?? '作品'}</h1>
                  {displayProject?.description && (
                    <p className="studio-project-summary">
                      {displayProject.description}
                    </p>
                  )}
                </header>
                <div
                  className="studio-workspace"
                  aria-busy={loading || undefined}
                >
                  {loading ? (
                    <WorkspaceLoading description="正在读取作品…" />
                  ) : readError ? (
                    <InlineAlert
                      type="error"
                      title="读取作品失败"
                      description={readError}
                      action={
                        <Button onClick={() => void load(activeId)}>
                          重新加载
                        </Button>
                      }
                    />
                  ) : project ? (
                    <>
                      {area === 'draft' ? (
                        <DraftWorkspace
                          key={`draft:${session}`}
                          {...childProps}
                          projectDescription={project.description}
                          onOpenManuscript={openDraftResult}
                          onOpenOutline={() => void switchArea('outline')}
                        />
                      ) : area === 'story' ? (
                        <StoryWorkspace
                          key={`story:${session}`}
                          {...childProps}
                        />
                      ) : area === 'outline' ? (
                        <OutlineWorkspace
                          key={`outline:${session}`}
                          {...childProps}
                          onOpenProposal={() => void switchArea('story')}
                        />
                      ) : area === 'chapter' ? (
                        <ChapterWorkspace
                          key={`chapter:${session}`}
                          {...childProps}
                          initialChapter={chapterDestination}
                          onOpenOutline={() => void switchArea('outline')}
                        />
                      ) : (
                        <ManuscriptWorkspace
                          key={`manuscript:${session}`}
                          {...childProps}
                          initialSelection={manuscriptDestination}
                          onOpenChapter={(identity) =>
                            void switchArea('chapter', identity)
                          }
                        />
                      )}
                    </>
                  ) : null}
                </div>
              </div>
            )}
          </div>
        </main>
      </div>
      <DrawerBackdrop className="studio-mobile-backdrop" />
      <DrawerContent className="studio-mobile-sidebar">
        <header className="studio-brand">
          <span className="studio-mark" aria-hidden="true">
            S
          </span>
          <DrawerTitle>StoryForge</DrawerTitle>
          <DrawerClose
            className="studio-icon-button studio-mobile-close"
            aria-label="关闭导航"
          >
            ×
          </DrawerClose>
        </header>
        {sidebar}
      </DrawerContent>
      {projectDialog !== null && (
        <ProjectDialog
          mode={projectDialog}
          initialValues={
            projectDialog === 'edit' && project
              ? { title: project.title, description: project.description }
              : { title: '', description: '' }
          }
          saving={projectSaving}
          onCancel={() => !projectSaving && setProjectDialog(null)}
          onSave={(values) => void saveProject(values)}
        />
      )}
    </Drawer>
  );
}
