// Phase 6 task_20 — Layout ErrorBoundary + Suspense integration tests.

import type { JSX } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route, Link } from 'react-router-dom';
import { Layout } from '../routes/Layout';
import { useAppStore } from '../stores/appStore';
import { useSettingsStore } from '../stores/settingsStore';

// The partner sheet renders data another phone wrote; when it throws it must not take
// the routed screen down with it (Codex fix-review 12-16 auth #2).
const inbox = vi.hoisted(() => ({ explode: false, rendered: false }));
vi.mock('../components/PartnerInbox', () => ({
  default: () => {
    inbox.rendered = true;
    if (inbox.explode) throw new Error('Objects are not valid as a React child (found: object with keys {a})');
    return null;
  },
}));

// Throw on render
function Bomb(): JSX.Element {
  throw new Error('test render error');
}

function WorkingScreen(): JSX.Element {
  return <p data-testid="working-screen">OK</p>;
}

function renderAt(path: string, screenEl: JSX.Element) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/app" element={<Layout />}>
          <Route index element={screenEl} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  useAppStore.getState().setAuthenticated(true);
  // U-01 — disclaimer gate now mounted in Layout; pre-accept so these
  // chrome/error-boundary tests assert their intended subject (modal would
  // otherwise overlay + steal focus).
  useSettingsStore.setState({ acceptedDisclaimer: true });
});

describe('Layout — ErrorBoundary + Suspense wrap Outlet (Phase 6 task_20)', () => {
  it('renders nested Outlet content normally', () => {
    renderAt('/app', <WorkingScreen />);
    expect(screen.getByTestId('working-screen')).toBeInTheDocument();
  });

  it('ErrorBoundary catches downstream throw + renders fallback UI', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    renderAt('/app', <Bomb />);
    expect(screen.getByText(/Something went wrong/i)).toBeInTheDocument();
    errSpy.mockRestore();
  });

  it('a crashing partner sheet renders nothing; the screen stays up', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    inbox.explode = true;
    inbox.rendered = false;
    try {
      renderAt('/app', <WorkingScreen />);
      await waitFor(() => expect(inbox.rendered).toBe(true));
      await new Promise((r) => setTimeout(r, 0));
      expect(screen.getByTestId('working-screen')).toBeInTheDocument();
      expect(screen.queryByTestId('error-boundary')).not.toBeInTheDocument();
    } finally {
      inbox.explode = false;
      errSpy.mockRestore();
    }
  });

  it('renders BottomNav persistent layout chrome', () => {
    renderAt('/app', <WorkingScreen />);
    // §i18n 2026-05-28 — EN default → aria-label "Main navigation".
    expect(screen.getByRole('navigation', { name: /Main navigation/i })).toBeInTheDocument();
  });

  it('main element + Suspense+ErrorBoundary structural wrap', () => {
    const { container } = renderAt('/app', <WorkingScreen />);
    expect(container.querySelector('main')).toBeInTheDocument();
  });

  it('wraps routed content in an .app-scroll surface (desktop nav freeze fix)', () => {
    // 2026-05-29 — the scroll overflow lives on .app-scroll, NOT on #root, so
    // the fixed BottomNav (containing block = #root via translateZ) pins to the
    // device screen on desktop instead of scrolling 1:1 with content. The
    // <main> must sit inside .app-scroll; BottomNav must sit OUTSIDE it so it
    // does not scroll with the content.
    const { container } = renderAt('/app', <WorkingScreen />);
    const scroll = container.querySelector('.app-scroll');
    expect(scroll).toBeInTheDocument();
    expect(scroll?.querySelector('main')).toBeInTheDocument();
    const nav = container.querySelector('nav[aria-label]');
    expect(nav).toBeInTheDocument();
    expect(scroll?.contains(nav as Node)).toBe(false);
  });
});

describe('Layout — scroll reset on navigation (bottom-of-tab carry-over fix)', () => {
  it('resets .app-scroll container scrollTop + window on pathname change', async () => {
    // 2026-05-30 — .app-scroll persists across tab changes (lives outside
    // <Routes>); a tab scrolled to the bottom otherwise keeps the new tab
    // pinned at the bottom. Assert both surfaces land at top on nav.
    const user = userEvent.setup();
    const winScroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    const { container } = render(
      <MemoryRouter initialEntries={['/app/a']}>
        <Routes>
          <Route path="/app" element={<Layout />}>
            <Route
              path="a"
              element={
                <Link to="/app/b" data-testid="go-b">
                  go b
                </Link>
              }
            />
            <Route path="b" element={<p data-testid="screen-b">B</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    );

    const scroll = container.querySelector('.app-scroll') as HTMLElement;
    // Simulate a user who scrolled the container to the bottom on tab A.
    scroll.scrollTop = 500;
    winScroll.mockClear();

    await user.click(screen.getByTestId('go-b'));

    expect(screen.getByTestId('screen-b')).toBeInTheDocument();
    expect(scroll.scrollTop).toBe(0);
    expect(winScroll).toHaveBeenCalledWith(0, 0);
    winScroll.mockRestore();
  });
});
