// A sheet covers the screens: TalkBack must not read (or press) what is under it.
import { Text } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { OverlayHost, OverlayModal, UnderOverlay } from '../OverlayModal';

it('an open sheet takes the screens under it out of the TalkBack order', () => {
  const under = <UnderOverlay><Text>screen</Text></UnderOverlay>;
  const hidden = (): unknown => screen.getByTestId('under-overlay', { includeHiddenElements: true }).props.importantForAccessibility;
  const view = render(<>{under}<OverlayHost /></>);
  expect(hidden()).toBe('auto');
  view.rerender(<>{under}<OverlayHost /><OverlayModal visible><Text>sheet</Text></OverlayModal></>);
  expect(hidden()).toBe('no-hide-descendants');
  view.rerender(<>{under}<OverlayHost /></>);
  expect(hidden()).toBe('auto');
});
