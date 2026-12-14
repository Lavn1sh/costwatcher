import React from 'react';
import { Button } from '@astryxdesign/core/Button';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Icon } from '@astryxdesign/core/Icon';
import { ExclamationTriangleIcon, TrashIcon } from '@heroicons/react/24/outline';

export function Skeleton({
  width = '100%',
  height = 16,
  radius = 6,
  style,
}: {
  width?: number | string;
  height?: number | string;
  radius?: number;
  style?: React.CSSProperties;
}) {
  return (
    <div
      className="cw-skeleton"
      aria-hidden="true"
      style={{ width, height, borderRadius: radius, ...style }}
    />
  );
}

export function SkeletonRows({ rows = 4, height = 44 }: { rows?: number; height?: number }) {
  return (
    <VStack gap={3} aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} height={height} radius={8} />
      ))}
    </VStack>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="cw-empty">
      <VStack gap={2} hAlign="center">
        <Text type="body" weight="semibold">
          {title}
        </Text>
        {description && (
          <Text type="supporting" color="secondary" style={{ maxWidth: 420, textAlign: 'center', lineHeight: 1.5 }}>
            {description}
          </Text>
        )}
        {actionLabel && onAction && (
          <div style={{ marginTop: 6 }}>
            <Button variant="secondary" size="sm" label={actionLabel} onClick={onAction} />
          </div>
        )}
      </VStack>
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="cw-alert cw-alert--error" role="alert">
      <HStack hAlign="between" vAlign="center" gap={3} style={{ flexWrap: 'wrap' }}>
        <HStack gap={2} vAlign="center">
          <Icon icon={ExclamationTriangleIcon} size="sm" style={{ color: 'var(--cw-red-text)', flexShrink: 0 }} />
          <Text type="body" style={{ color: 'var(--cw-red-text)' }}>
            {message}
          </Text>
        </HStack>
        {onRetry && (
          <Button variant="secondary" size="sm" label="Retry" onClick={onRetry} />
        )}
      </HStack>
    </div>
  );
}

export function FieldLabel({
  htmlFor,
  children,
}: {
  htmlFor: string;
  children: React.ReactNode;
}) {
  return (
    <label htmlFor={htmlFor} className="cw-field-label">
      {children}
    </label>
  );
}

export function InlineConfirm({
  isConfirming,
  onRequest,
  onConfirm,
  onCancel,
  label = 'Delete',
  confirmLabel = 'Confirm',
  isIconOnly = false,
  isLoading = false,
}: {
  isConfirming: boolean;
  onRequest: () => void;
  onConfirm: () => void;
  onCancel: () => void;
  label?: string;
  confirmLabel?: string;
  isIconOnly?: boolean;
  isLoading?: boolean;
}) {
  if (isConfirming) {
    return (
      <HStack gap={1} vAlign="center">
        <Button
          variant="destructive"
          size="sm"
          label={confirmLabel}
          isLoading={isLoading}
          onClick={onConfirm}
        />
        <Button
          variant="ghost"
          size="sm"
          label="Cancel"
          isDisabled={isLoading}
          onClick={onCancel}
        />
      </HStack>
    );
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      label={label}
      isIconOnly={isIconOnly}
      icon={<Icon icon={TrashIcon} size="sm" style={{ color: 'var(--cw-red-text)' }} />}
      onClick={onRequest}
    />
  );
}
