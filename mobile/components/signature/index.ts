// Signature primitives (shared layer of the Signature redesign). Screens build on these.
export { Decor, SignatureSeal, decorProps } from './Decor';
export { SignatureCard, cutPath, CUT, type SignatureCardProps } from './SignatureCard';
export { SignatureButton, primaryFill, buttonRadius, type SignatureButtonProps } from './SignatureButton';
export { SignatureSegmented, type SegmentOption, type SignatureSegmentedProps } from './SignatureSegmented';
export { SectionLabel, DisplayTitle, displayTitleStyle, type DisplaySize, type SectionLabelProps, type DisplayTitleProps } from './SignatureText';
export { SignatureReadinessRing, type SignatureReadinessRingProps } from './ReadinessRing';
export { SIGNATURE_METRICS, SIGNATURE_FONTS, useSignature, signatureOf, ringArc, ringGeometry, type Signature } from '../../lib/skins/signature';
