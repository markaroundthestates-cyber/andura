// ══ ERROR BOUNDARY (RN port) — per-route fallback UI ══════════════════════
// RN twin of src/react/components/ErrorBoundary.tsx. Catches render errors,
// shows a fallback with retry + reload. Same props (children / fallbackTitle),
// same testIDs (error-boundary / error-reset / error-reload), same i18n keys.
// Reuses the SHARED, bundler-decoupled util layer (src/util/sentry.js +
// logger.js — both RN-safe via the env shim) so observability stays
// single-source. RN has no window.location.reload; "reload" re-mounts the
// subtree by resetting state (the closest native equivalent — a full app
// relaunch is the user's OS-level action).

import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { View, Text, Pressable } from 'react-native';
import { captureException } from '../../src/util/sentry.js';
import { logger } from '../../src/util/logger.js';
import { useTheme } from '../lib/theme';
import { t } from '../../src/i18n/index.js';
import { recordCrash } from '../lib/crashLog';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
  /** When this changes (e.g. the route) an errored boundary clears itself, so moving
   *  to another screen recovers without remounting the navigator below. */
  resetKey?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  override componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    logger.error('[ErrorBoundary] caught render error:', error, errorInfo);
    recordCrash(error, 'render');
    captureException(error, {
      tags: { source: 'react-error-boundary' },
      extra: { componentStack: errorInfo.componentStack },
    });
  }

  override componentDidUpdate(prev: ErrorBoundaryProps): void {
    if (this.state.hasError && prev.resetKey !== this.props.resetKey) this.handleReset();
  }

  handleReset = (): void => {
    this.setState({ hasError: false, error: null });
  };

  override render(): ReactNode {
    if (this.state.hasError) {
      return (
        <ErrorFallback title={this.props.fallbackTitle} onReset={this.handleReset} />
      );
    }
    return this.props.children;
  }
}

// A function component, so the fallback can read the active theme.
function ErrorFallback({ title, onReset }: { title: string | undefined; onReset: () => void }): React.JSX.Element {
  const { colors } = useTheme();
  return (
    <View
      testID="error-boundary"
      accessibilityRole="alert"
      style={{ backgroundColor: colors.paper, flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}
    >
      <Text style={{ fontSize: 20, fontWeight: '600', color: colors.ink, marginBottom: 8, textAlign: 'center' }}>
        {title ?? t('errorBoundary.title')}
      </Text>
      <Text style={{ fontSize: 14, color: colors.ink2, marginBottom: 24, maxWidth: 280, textAlign: 'center' }}>
        {t('errorBoundary.body')}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'center' }}>
        <Pressable
          testID="error-reset"
          hitSlop={{ top: 3, bottom: 3 }}
          accessibilityRole="button"
          onPress={onReset}
          style={{ backgroundColor: colors.brick, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 14 }}
        >
          <Text style={{ fontSize: 14, fontWeight: '600', color: colors.onBrick }}>
            {t('errorBoundary.retryCta')}
          </Text>
        </Pressable>
        <Pressable
          testID="error-reload"
          hitSlop={{ top: 3, bottom: 3 }}
          accessibilityRole="button"
          onPress={onReset}
          className="border"
          style={{ backgroundColor: colors.paper2, borderColor: colors.lineStrong, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 12 }}
        >
          <Text style={{ fontSize: 14, fontWeight: '600', color: colors.ink }}>
            {t('errorBoundary.reloadCta')}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}
