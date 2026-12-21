'use client';

import { useId, useRef, useState } from 'react';
import { Field, FieldError, FieldLabel } from '@ui-sdk/react/field';
import { Input } from '@ui-sdk/react/input';
import type { ProjectInput } from '@storyforge/ai/schemas';
import { Button, CountedTextarea } from '../../components/ui/controls';
import { StudioDialog } from '../../components/ui/dialog';

export function ProjectDialog({
  mode,
  initialValues,
  saving,
  onCancel,
  onSave,
}: {
  mode: 'create' | 'edit';
  initialValues: ProjectInput;
  saving: boolean;
  onCancel: () => void;
  onSave: (values: ProjectInput) => void;
}) {
  const formId = useId();
  const titleInput = useRef<HTMLInputElement>(null);
  const [values, setValues] = useState(initialValues);
  const [titleError, setTitleError] = useState(false);

  return (
    <StudioDialog
      title={mode === 'edit' ? '修改作品信息' : '创建作品'}
      onClose={onCancel}
      closeDisabled={saving}
      actions={
        <>
          <Button disabled={saving} onClick={onCancel}>
            取消
          </Button>
          <Button
            data-variant="primary"
            type="submit"
            form={formId}
            busy={saving}
          >
            保存作品
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="space-y-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (saving) return;
          if (!values.title.trim()) {
            setTitleError(true);
            titleInput.current?.focus();
            return;
          }
          onSave(values);
        }}
      >
        <Field invalid={titleError} className="space-y-2">
          <FieldLabel>作品标题</FieldLabel>
          <Input
            ref={titleInput}
            required
            maxLength={100}
            value={values.title}
            disabled={saving}
            onValueChange={(title) => {
              setValues((current) => ({ ...current, title }));
              if (title.trim()) setTitleError(false);
            }}
          />
          {titleError && (
            <FieldError className="text-sm text-red-800">
              请输入作品标题
            </FieldError>
          )}
        </Field>
        <Field className="space-y-2">
          <FieldLabel>作品描述</FieldLabel>
          <CountedTextarea
            rows={4}
            maxLength={1000}
            value={values.description}
            disabled={saving}
            onValueChange={(description) =>
              setValues((current) => ({ ...current, description }))
            }
          />
        </Field>
      </form>
    </StudioDialog>
  );
}
