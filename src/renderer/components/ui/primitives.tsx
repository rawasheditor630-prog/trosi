import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import * as SelectPrimitive from '@radix-ui/react-select';
import * as SliderPrimitive from '@radix-ui/react-slider';
import { AlertCircle, Check, CheckCircle2, ChevronDown, Info } from 'lucide-react';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
}

export function Button({
  variant = 'secondary',
  size = 'md',
  className = '',
  type = 'button',
  ...props
}: ButtonProps) {
  const base =
    'inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 font-medium transition-colors duration-150 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed rounded-[var(--radius-control)] border';

  const sizing =
    size === 'sm' ? 'h-8 px-3 text-[13px]' : 'h-9 px-4 text-[14px]';

  const styles: Record<NonNullable<ButtonProps['variant']>, string> = {
    primary:
      'bg-[var(--color-accent-fill)] text-[var(--color-on-accent)] border-transparent hover:bg-[var(--color-accent-fill-hover)]',
    secondary:
      'bg-[var(--color-surface)] text-[var(--color-text)] border-[var(--color-border)] hover:bg-[var(--color-surface-subtle)]',
    ghost:
      'bg-transparent text-[var(--color-text-secondary)] border-transparent hover:bg-[var(--color-surface-subtle)] hover:text-[var(--color-text)]',
    danger:
      'bg-[var(--color-status-error-bg)] text-[var(--color-status-error)] border-[var(--color-border)] hover:opacity-90',
  };

  return <button type={type} className={`${base} ${sizing} ${styles[variant]} ${className}`} {...props} />;
}

export function Panel({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`bg-[var(--color-surface)] border border-[var(--color-border)] rounded-[var(--radius-panel)] ${className}`}
    >
      {children}
    </section>
  );
}

export function FieldLabel({
  htmlFor,
  children,
}: {
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className="block text-[13px] font-medium text-[var(--color-text-secondary)] mb-1.5"
    >
      {children}
    </label>
  );
}

export function TextInput({
  className = '',
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`w-full h-9 px-3 rounded-[var(--radius-control)] bg-[var(--color-background)] border border-[var(--color-border)] text-[14px] text-[var(--color-text)] placeholder:text-[var(--color-text-secondary)] ${className}`}
      {...props}
    />
  );
}

export function SelectField({
  value,
  onValueChange,
  options,
  ariaLabel,
  placeholder,
}: {
  value: string;
  onValueChange: (val: string) => void;
  options: Array<{ value: string; label: string }>;
  ariaLabel: string;
  placeholder?: string;
}) {
  return (
    <SelectPrimitive.Root value={value} onValueChange={onValueChange}>
      <SelectPrimitive.Trigger
        aria-label={ariaLabel}
        className="w-full h-9 px-3 inline-flex items-center justify-between gap-2 rounded-[var(--radius-control)] bg-[var(--color-background)] border border-[var(--color-border)] text-[14px] text-[var(--color-text)] cursor-pointer"
      >
        <SelectPrimitive.Value placeholder={placeholder} />
        <SelectPrimitive.Icon>
          <ChevronDown className="w-4 h-4 text-[var(--color-text-secondary)]" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={4}
          className="z-50 min-w-[160px] max-h-64 overflow-y-auto bg-[var(--color-surface)] border border-[var(--color-border)] rounded-[var(--radius-control)] p-1"
        >
          <SelectPrimitive.Viewport>
            {options.map((opt) => (
              <SelectPrimitive.Item
                key={opt.value}
                value={opt.value}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[13px] rounded-[var(--radius-control)] text-[var(--color-text)] cursor-pointer select-none data-[highlighted]:bg-[var(--color-surface-subtle)] outline-none"
              >
                <SelectPrimitive.ItemText>{opt.label}</SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator>
                  <Check className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}

export function SwitchField({
  id,
  label,
  description,
  checked,
  onCheckedChange,
}: {
  id: string;
  label: string;
  description?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-3 py-1">
      <div className="min-w-0">
        <label htmlFor={id} className="block text-[14px] font-medium text-[var(--color-text)] cursor-pointer">
          {label}
        </label>
        {description ? (
          <p className="text-[12px] text-[var(--color-text-secondary)] mt-0.5">{description}</p>
        ) : null}
      </div>
      <SwitchPrimitive.Root
        id={id}
        checked={checked}
        onCheckedChange={onCheckedChange}
        className="w-10 h-6 shrink-0 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-subtle)] data-[state=checked]:bg-[var(--color-accent-fill)] data-[state=checked]:border-transparent transition-colors duration-1000 ease-in-out cursor-pointer p-0.5"
      >
        <SwitchPrimitive.Thumb className="block w-4 h-4 rounded-full bg-[var(--color-surface)] transition-transform duration-1000 ease-in-out data-[state=checked]:translate-x-4 rtl:data-[state=checked]:-translate-x-4" />
      </SwitchPrimitive.Root>
    </div>
  );
}

export function SliderField({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (val: number) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[13px]">
        <span className="text-[var(--color-text-secondary)] font-medium">{label}</span>
        <span className="tabular-nums font-medium text-[var(--color-text)]">
          {value}
          {unit}
        </span>
      </div>
      <SliderPrimitive.Root
        value={[value]}
        min={min}
        max={max}
        step={step}
        onValueChange={(vals) => {
          const next = vals[0];
          if (next !== undefined) onChange(next);
        }}
        className="relative flex items-center select-none touch-none w-full h-5 cursor-pointer"
      >
        <SliderPrimitive.Track className="bg-[var(--color-surface-subtle)] relative grow rounded-full h-1.5 border border-[var(--color-border)]">
          <SliderPrimitive.Range className="absolute bg-[var(--color-accent-fill)] rounded-full h-full" />
        </SliderPrimitive.Track>
        <SliderPrimitive.Thumb
          aria-label={label}
          className="block w-4 h-4 rounded-full bg-[var(--color-surface)] border border-[var(--color-accent)] cursor-pointer"
        />
      </SliderPrimitive.Root>
    </div>
  );
}

export function ProgressBar({ percent }: { percent: number }) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const floatClamped = Math.max(0, Math.min(100, percent));
  return (
    <div
      role="progressbar"
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
      className="w-full h-1.5 rounded-full bg-[var(--color-surface-subtle)] overflow-hidden"
    >
      <div
        className="h-full bg-[var(--color-accent-fill)] transition-[width] duration-150"
        style={{ width: `${floatClamped}%` }}
      />
    </div>
  );
}

export function StatusBanner({
  tone,
  children,
}: {
  tone: 'info' | 'success' | 'warning' | 'error';
  children: ReactNode;
}) {
  const styles = {
    info: 'bg-[var(--color-accent-subtle)] text-[var(--color-accent)] border-[var(--color-border)]',
    success: 'bg-[var(--color-status-success-bg)] text-[var(--color-status-success)] border-[var(--color-border)]',
    warning: 'bg-[var(--color-status-warning-bg)] text-[var(--color-status-warning)] border-[var(--color-border)]',
    error: 'bg-[var(--color-status-error-bg)] text-[var(--color-status-error)] border-[var(--color-border)]',
  };
  const Icon = tone === 'success' ? CheckCircle2 : tone === 'info' ? Info : AlertCircle;

  return (
    <div
      role="status"
      className={`flex items-start gap-2.5 px-3 py-2.5 rounded-[var(--radius-control)] border text-[13px] ${styles[tone]}`}
    >
      <Icon className="w-4 h-4 shrink-0 mt-0.5" />
      <div className="min-w-0 leading-relaxed">{children}</div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  subtitle,
  action,
}: {
  icon: ReactNode;
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-6">
      <div className="w-11 h-11 rounded-[var(--radius-panel)] bg-[var(--color-surface-subtle)] border border-[var(--color-border)] flex items-center justify-center text-[var(--color-text-secondary)] mb-4">
        {icon}
      </div>
      <h3 className="text-[16px] font-semibold text-[var(--color-text)]">{title}</h3>
      {subtitle ? (
        <p className="text-[13px] text-[var(--color-text-secondary)] mt-1.5 max-w-md leading-relaxed">
          {subtitle}
        </p>
      ) : null}
      {action ? <div className="mt-5 flex items-center gap-2.5">{action}</div> : null}
    </div>
  );
}
