import type { ComponentProps, ReactNode } from 'react';

export function Card({
  title,
  extra,
  className,
  headingClassName,
  children,
  ...props
}: Omit<ComponentProps<'section'>, 'title'> & {
  title: string;
  extra?: ReactNode;
  headingClassName?: string;
  children: ReactNode;
}) {
  return (
    <section {...props} className={`studio-card ${className ?? ''}`}>
      <header className="studio-card-header">
        <h2 className={headingClassName}>{title}</h2>
        {extra != null && <div>{extra}</div>}
      </header>
      <div className="studio-card-body">{children}</div>
    </section>
  );
}

export function InlineAlert({
  type,
  title,
  description,
  action,
  className,
}: {
  type: 'info' | 'success' | 'warning' | 'error';
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`studio-alert ${className ?? ''}`}
      data-tone={type}
      role={type === 'error' ? 'alert' : undefined}
    >
      <div className="min-w-0">
        <div className="font-semibold">{title}</div>
        {description != null && (
          <div className="mt-1 break-words">{description}</div>
        )}
      </div>
      {action != null && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function Badge({
  color,
  children,
}: {
  color?: 'gold' | 'blue' | 'green' | 'orange' | 'red';
  children: ReactNode;
}) {
  return (
    <span className="studio-badge" data-tone={color}>
      {children}
    </span>
  );
}

export function Loading({
  description,
  size,
}: {
  description: string;
  size?: 'small';
}) {
  return (
    <span className="studio-loading" data-size={size} role="status">
      <span className="studio-spinner" aria-hidden="true" />
      {description}
    </span>
  );
}

export function WorkspaceLoading({ description }: { description: string }) {
  return (
    <div className="studio-workspace-loading">
      <Loading description={description} />
      <div className="studio-loading-lines" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}

export function EmptyState({ description }: { description: string }) {
  return <p className="py-8 text-center text-sm text-muted">{description}</p>;
}
