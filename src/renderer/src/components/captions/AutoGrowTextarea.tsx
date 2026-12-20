import type { ComponentPropsWithoutRef, ReactElement } from 'react';
import { useLayoutEffect, useRef } from 'react';

type AutoGrowTextareaProps = Omit<ComponentPropsWithoutRef<'textarea'>, 'value' | 'onChange'> & {
  value: string;
  onValueChange(value: string): void;
};

/** Textarea that grows with its content; explicit '\n' line breaks are kept. */
export function AutoGrowTextarea({
  value,
  onValueChange,
  className,
  ...rest
}: AutoGrowTextareaProps): ReactElement {
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;

    // scrollHeight excludes the border; without it the box is 2px short and shows a scrollbar.
    function fit(field: HTMLTextAreaElement) {
      field.style.height = 'auto';
      field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`;
    }
    fit(element);
    if (typeof ResizeObserver === 'undefined') return;
    let width = element.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width === element.clientWidth) return;
      width = element.clientWidth;
      fit(element);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [value]);

  return (
    <textarea
      {...rest}
      ref={ref}
      rows={1}
      className={className ? `textarea ${className}` : 'textarea'}
      value={value}
      onChange={(event) => onValueChange(event.target.value)}
    />
  );
}
