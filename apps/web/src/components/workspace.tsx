'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, App, Button, Segmented, Spin } from 'antd';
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
import { StoryWorkspace } from '../features/story-proposals/story-workspace';
import { OutlineWorkspace } from '../features/novel-outlines/outline-workspace';
import { ChapterWorkspace } from '../features/chapters/chapter-workspace';
import { ManuscriptWorkspace } from '../features/manuscript/manuscript-workspace';
import { DraftWorkspace } from '../features/manuscript/draft-workspace';
import {
  cleanStatus,
  useDiscardConfirmation,
  type WorkspaceStatus,
} from '../features/workspace-status';

type Area = 'draft' | 'story' | 'outline' | 'chapter' | 'manuscript';

export function Workspace() {
  const { message } = App.useApp();
  const confirmDiscard = useDiscardConfirmation();
  const [projects, setProjects] = useState<Project[]>([]);
  const [project, setProject] = useState<Project | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [area, setArea] = useState<Area>('draft');
  const [session, setSession] = useState(0);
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
  const switchProject = async (id: string) => {
    if (busy || activeId === id) return;
    if (await confirmDiscard(status.dirty)) await load(id);
  };
  const switchArea = async (
    next: Area,
    destination: ChapterIdentity | null = null,
  ) => {
    if (busy || next === area) return;
    if (await confirmDiscard(status.dirty)) {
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
        setArea('draft');
        await load(result.id);
      }
      setProjectDialog(null);
      onSaved();
      message.success('作品已保存');
    } catch (error) {
      message.error(errorMessage(error));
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
  return (
    <div className="studio">
      <div className="studio-shell">
        <aside className="studio-library">
          <header className="studio-brand">
            <span className="studio-mark" aria-hidden="true">
              S
            </span>
            <div>
              <div className="studio-wordmark">StoryForge</div>
              <div className="studio-brand-caption">小说创作工作台</div>
            </div>
          </header>
          <div className="studio-library-heading">
            <h2>我的作品</h2>
            <Button
              type="text"
              size="small"
              className="studio-add-project"
              disabled={busy}
              onClick={() => setProjectDialog('create')}
            >
              ＋ 新建
            </Button>
          </div>
          {listLoading && <Spin size="small" description="正在读取作品…" />}
          {listError && (
            <Alert
              type="error"
              title="作品列表读取失败"
              description={listError}
              action={<Button onClick={onSaved}>重试</Button>}
            />
          )}
          {!listLoading && !listError && projects.length === 0 && (
            <p className="studio-library-empty">还没有作品</p>
          )}
          <nav className="studio-projects" aria-label="作品列表">
            {projects.map((p) => (
              <button
                type="button"
                key={p.id}
                disabled={busy}
                aria-pressed={activeId === p.id}
                onClick={() => void switchProject(p.id)}
                className="studio-project"
              >
                <span className="studio-project-cover" aria-hidden="true">
                  {Array.from(p.title)[0]}
                </span>
                <div className="min-w-0">
                  <div className="truncate font-medium" title={p.title}>
                    {p.title}
                  </div>
                  {p.description && (
                    <div className="studio-project-description truncate">
                      {p.description}
                    </div>
                  )}
                </div>
              </button>
            ))}
          </nav>
        </aside>
        <main className="studio-main">
          {loading ? (
            <div className="p-16 text-center">
              <Spin description="正在读取作品…" />
            </div>
          ) : readError ? (
            <Alert
              type="error"
              title="读取作品失败"
              description={readError}
              action={
                <Button onClick={() => activeId && void load(activeId)}>
                  重新加载
                </Button>
              }
            />
          ) : !project ? (
            <div className="studio-welcome">
              <div className="studio-welcome-copy">
                <h1>{projects.length ? '打开一本小说' : '写你的第一部小说'}</h1>
                <p>
                  {projects.length
                    ? '从作品列表选择一本小说，继续创作。'
                    : '输入一个创意，生成一部可以从头读到结局的小说初稿。'}
                </p>
                <Button
                  type="primary"
                  size="large"
                  disabled={busy}
                  onClick={() => setProjectDialog('create')}
                >
                  创建作品
                </Button>
              </div>
              <div className="studio-book" aria-hidden="true">
                <div className="studio-book-cover">
                  <span>S</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="studio-content">
              <header className="studio-project-header">
                <div className="min-w-0">
                  <h1>{project.title}</h1>
                  {project.description && (
                    <p className="studio-project-summary">
                      {project.description}
                    </p>
                  )}
                </div>
                <div className="studio-project-actions">
                  <span
                    className="studio-status"
                    data-dirty={status.dirty}
                    role="status"
                  >
                    {status.label}
                  </span>
                  <Button
                    disabled={busy}
                    onClick={() => setProjectDialog('edit')}
                  >
                    编辑作品信息
                  </Button>
                </div>
              </header>
              <div className="studio-workflow">
                <Segmented<Area>
                  className="studio-workflow-control"
                  aria-label="创作工作区"
                  value={area}
                  disabled={busy}
                  options={[
                    { label: '一键成稿', value: 'draft' },
                    { label: '故事提案', value: 'story' },
                    { label: '小说大纲', value: 'outline' },
                    { label: '小说正文', value: 'chapter' },
                    { label: '整稿阅读', value: 'manuscript' },
                  ]}
                  onChange={(value) => void switchArea(value)}
                />
              </div>
              {area === 'draft' ? (
                <DraftWorkspace
                  key={`draft:${session}`}
                  {...childProps}
                  projectDescription={project.description}
                  onOpenManuscript={openDraftResult}
                  onOpenOutline={() => void switchArea('outline')}
                />
              ) : area === 'story' ? (
                <StoryWorkspace key={`story:${session}`} {...childProps} />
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
            </div>
          )}
        </main>
      </div>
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
    </div>
  );
}
