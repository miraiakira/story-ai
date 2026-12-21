'use client';

import type { ComponentProps, ReactNode } from 'react';
import { Button as SDKButton } from '@ui-sdk/react/button';
import {
  Checkbox as SDKCheckbox,
  CheckboxIndicator,
} from '@ui-sdk/react/checkbox';
import { Field, FieldLabel } from '@ui-sdk/react/field';
import {
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
} from '@ui-sdk/react/number-input';
import {
  Progress,
  ProgressIndicator,
  ProgressTrack,
  ProgressValue,
} from '@ui-sdk/react/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@ui-sdk/react/select';
import { Textarea } from '@ui-sdk/react/textarea';

export function Button({
  busy = false,
  disabled,
  children,
  ...props
}: Omit<ComponentProps<typeof SDKButton>, 'children'> & {
  busy?: boolean;
  children?: ReactNode;
}) {
  return (
    <SDKButton
      {...props}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
    >
      {busy && <span className="studio-spinner" aria-hidden="true" />}
      {children}
    </SDKButton>
  );
}

export function CountedTextarea({
  value,
  maxLength,
  ...props
}: ComponentProps<typeof Textarea> & { value: string; maxLength: number }) {
  return (
    <span className="block">
      <Textarea {...props} value={value} maxLength={maxLength} />
      <span
        className="mt-1 block text-right text-xs text-muted"
        aria-hidden="true"
      >
        {value.length} / {maxLength}
      </span>
    </span>
  );
}

export function IntegerInput({
  label,
  className,
  ...props
}: Pick<
  ComponentProps<typeof NumberInput>,
  'min' | 'max' | 'disabled' | 'value' | 'onValueChange'
> & {
  label: string;
  className?: string;
}) {
  return (
    <Field className="space-y-2">
      <FieldLabel>{label}</FieldLabel>
      <NumberInput {...props} step={1}>
        <NumberInputGroup className={className}>
          <NumberInputControl />
          <NumberInputDecrement aria-label={`减少${label}`}>
            −
          </NumberInputDecrement>
          <NumberInputIncrement aria-label={`增加${label}`}>
            +
          </NumberInputIncrement>
        </NumberInputGroup>
      </NumberInput>
    </Field>
  );
}

export function ChoiceSelect<T extends string>({
  label,
  items,
  value,
  onValueChange,
  disabled,
  placeholder,
  className,
}: {
  label: string;
  items: readonly { value: T; label: string }[];
  value: T | null;
  onValueChange: (value: T) => void;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
}) {
  return (
    <Select<T>
      value={value}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next);
      }}
      disabled={disabled}
      placeholder={placeholder}
      itemToLabel={(value) =>
        items.find((item) => item.value === value)?.label ?? value
      }
    >
      <SelectTrigger aria-label={label} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map(({ value, label }) => (
          <SelectItem key={value} value={value} label={label}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function Checkbox({
  checked,
  onCheckedChange,
  children,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="inline-flex items-start gap-2">
      <SDKCheckbox
        checked={checked}
        onCheckedChange={(next) => onCheckedChange(next === true)}
      >
        <CheckboxIndicator aria-hidden="true">✓</CheckboxIndicator>
      </SDKCheckbox>
      <span>{children}</span>
    </label>
  );
}

export function ChapterProgress({
  saved,
  total,
}: {
  saved: number;
  total: number;
}) {
  return (
    <Progress value={saved} max={total} aria-label="成稿进度">
      <ProgressTrack>
        <ProgressIndicator />
      </ProgressTrack>
      <ProgressValue>{() => `${saved}/${total} 章`}</ProgressValue>
    </Progress>
  );
}
