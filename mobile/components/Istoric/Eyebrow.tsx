// Small spaced label above a History card: the Pulse Kicker on the standard theme,
// the pack's SectionLabel with a Signature theme. Same testID either way.
import type { ReactNode } from 'react';
import { Kicker } from '../pulse/Kicker';
import { SectionLabel, useSignature } from '../signature';

export function Eyebrow({ children, color }: { children: ReactNode; color?: string }) {
  const sig = useSignature();
  if (sig.shape === 'plain') return <Kicker color={color}>{children}</Kicker>;
  return <SectionLabel testID="pulse-kicker" header={false}>{children}</SectionLabel>;
}
