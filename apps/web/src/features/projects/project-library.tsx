import Image from 'next/image';
import type { Project } from '@storyforge/ai/schemas';
import { Button } from '../../components/ui/controls';
import { InlineAlert, Loading } from '../../components/ui/presentation';
import { WorkspaceIcon } from '../../components/workspace-navigation';

const projectDate = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'medium',
});

export function ProjectLibrary({
  projects,
  loading,
  error,
  onCreate,
  onProject,
  onRetry,
}: {
  projects: Project[];
  loading: boolean;
  error: string;
  onCreate: () => void;
  onProject: (id: string) => void;
  onRetry: () => void;
}) {
  return (
    <div className="studio-library-page">
      <header className="studio-library-hero">
        <div className="studio-library-intro">
          <h1>作品库</h1>
          <p>从一个故事创意开始，把提案、大纲和正文写成完整初稿。</p>
          <Button data-variant="primary" onClick={onCreate}>
            <WorkspaceIcon name="plus" />
            创建作品
          </Button>
        </div>
        <Image
          src="/writing-desk.webp"
          width={840}
          height={560}
          sizes="(max-width: 580px) 220px, 360px"
          loading="eager"
          className="studio-library-art"
          alt=""
        />
      </header>

      <section
        className="studio-library-collection"
        aria-labelledby="studio-library-title"
      >
        <div className="studio-collection-heading">
          <h2 id="studio-library-title">我的作品</h2>
          {!loading && !error && <span>{projects.length} 部作品</span>}
        </div>
        <div
          className="studio-collection-list"
          aria-busy={loading || undefined}
        >
          <div className="studio-collection-columns">
            <span>作品名称</span>
            <span>最近更新</span>
          </div>
          {error ? (
            <InlineAlert
              type="error"
              title="作品列表读取失败"
              description={error}
              action={<Button onClick={onRetry}>重试</Button>}
            />
          ) : loading ? (
            <div className="studio-collection-empty">
              <Loading description="正在读取作品…" />
            </div>
          ) : projects.length === 0 ? (
            <p className="studio-collection-empty">还没有作品。</p>
          ) : (
            <ul>
              {projects.map(({ id, title, description, updatedAt }) => (
                <li key={id}>
                  <Button
                    data-variant="plain"
                    className="studio-collection-row"
                    aria-label={`打开 ${title}`}
                    onClick={() => onProject(id)}
                  >
                    <span className="studio-collection-name">
                      <span className="studio-project-icon">
                        <WorkspaceIcon name="document" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-medium">
                          {title}
                        </span>
                        {description && (
                          <span className="studio-collection-description">
                            {description}
                          </span>
                        )}
                      </span>
                    </span>
                    <time dateTime={updatedAt}>
                      {projectDate.format(new Date(updatedAt))}
                    </time>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
