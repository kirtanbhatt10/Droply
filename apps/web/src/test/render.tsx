import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';

/** Renders a page inside a router at `path`, with a probe that exposes the current location. */
export function renderAt(
  ui: ReactElement,
  { path = '/', route = '*' }: { path?: string; route?: string } = {},
) {
  const user = userEvent.setup();
  const result = render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path={route} element={ui} />
        <Route path="/send" element={<p>send page</p>} />
        <Route path="/join" element={<p>join page</p>} />
      </Routes>
    </MemoryRouter>,
  );
  return { user, ...result };
}
