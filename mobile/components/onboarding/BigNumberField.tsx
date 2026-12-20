// ══ ONBOARDING — Pulse big-number field (RN port) ═════════════════════════
// Twin of src/react/routes/screens/onboarding/BigNumberField.tsx. A thin
// presentation wrapper — all the brain (NaN guard, store commit, bounds, aria)
// is passed in by the calling step so age/kg/cm keep their exact testIDs +
// validation. Markup -> View/Text/TextInput; the web's huge centered figure on a
// volt underline + unit beside + helper/error line is reproduced. The web
// type="number" -> RN keyboardType (numeric/decimal-pad). The error testID
// derives from the input testId exactly as on web (`${testId minus -input}-error`).

import { useState } from 'react';
import { View, Text, TextInput } from 'react-native';
import { useTheme } from '../../lib/theme';

export interface NumericStepProps {
  value: number | null;
  onChange: (v: number | null) => void;
}

export interface BigNumberFieldProps extends NumericStepProps {
  unit: string;
  helper: string;
  error: string | null;
  inputId: string;
  errorId: string;
  testId: string;
  ariaLabel: string;
  placeholder: string;
  min: number;
  max: number;
  step?: string;
  inputMode: 'numeric' | 'decimal';
  enterKeyHint: 'next' | 'done';
}

export function BigNumberField({
  value,
  onChange,
  unit,
  helper,
  error,
  errorId,
  testId,
  ariaLabel,
  placeholder,
  inputMode,
  enterKeyHint,
}: BigNumberFieldProps): React.JSX.Element {
  const { colors } = useTheme();
  // Typed text: the number alone drops a trailing "." and "82.5" becomes 825.
  const [text, setText] = useState(value == null ? '' : String(value));
  return (
    <View style={{ alignItems: 'center', gap: 12, paddingTop: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
        <TextInput
          value={text}
          // Paste of non-numeric ("abc") yields Number("abc")=NaN -> guard with
          // Number.isFinite before commit (web parity).
          onChangeText={(raw) => {
            const v = inputMode === 'decimal' ? raw.replace(',', '.') : raw;
            setText(v);
            if (!v) return onChange(null);
            const n = Number(v);
            onChange(Number.isFinite(n) ? n : null);
          }}
          // Digits only: "e.g. 32" at this size wraps onto a second line on a phone.
          placeholder={placeholder.replace(/^\D+/, '')}
          placeholderTextColor={colors.ink3}
          keyboardType={inputMode === 'decimal' ? 'decimal-pad' : 'number-pad'}
          returnKeyType={enterKeyHint === 'done' ? 'done' : 'next'}
          // Web parity (web BigNumberField input autoComplete="off"): RNW defaults
          // the DOM autocomplete attr to "on" when this prop is omitted, which lets
          // the browser overlay an autofill label (e.g. a saved "EGN"/personal-number
          // entry) on these bare numeric fields. "off" suppresses it.
          autoComplete="off"
          accessibilityLabel={ariaLabel}
          testID={testId}
          className="font-mono font-bold"
          style={{
            width: 150,
            textAlign: 'center',
            fontSize: 58,
            lineHeight: 60,
            color: colors.ink,
            borderBottomWidth: 2,
            borderBottomColor: colors.accent.volt,
            paddingBottom: 4,
          }}
        />
        <Text className="font-display font-semibold" style={{ color: colors.ink2, fontSize: 22 }}>{unit}</Text>
      </View>
      {error ? (
        <Text
          nativeID={errorId}
          accessibilityRole="alert"
          testID={`${testId.replace('-input', '')}-error`}
          style={{ color: colors.brickDark, fontSize: 14, textAlign: 'center' }}
        >
          {error}
        </Text>
      ) : (
        <Text style={{ color: colors.ink3, fontSize: 12, textAlign: 'center' }}>{helper}</Text>
      )}
    </View>
  );
}
