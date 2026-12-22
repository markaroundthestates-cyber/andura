// RN twin of src/react/components/Workout/MachineNoteSheet.tsx.

import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { OverlayModal } from '../OverlayModal';
import { PressScale } from '../Press';
import { useTheme } from '../../lib/theme';
import { useSignatureShapes } from './SignatureSurface';
import type { MachineNoteState } from '../../../src/react/routes/screens/antrenor/workout/useMachineNote';
import { MACHINE_NOTE_MAX } from '../../../src/engine/dp/machineNotes.js';
import { t } from '../../../src/i18n/index.js';

export function MachineNoteButton({ state }: { state: MachineNoteState }): React.JSX.Element {
  const { colors } = useTheme();
  const shapes = useSignatureShapes();
  return (
    <PressScale
      testID="machine-note-edit"
      accessibilityRole="button"
      onPress={state.edit}
      style={{
        marginTop: 12,
        minHeight: 48,
        paddingHorizontal: 12,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 14,
        borderWidth: 1,
        borderColor: colors.lineStrong,
        backgroundColor: colors.paper2,
        ...shapes.button,
      }}
    >
      <Text style={{ fontSize: 14, fontWeight: '600', color: colors.ink, textAlign: 'center' }}>
        {t(state.note ? 'workout.machineNote.edit' : 'workout.machineNote.add')}
      </Text>
    </PressScale>
  );
}

export function MachineNoteSheet({ state, exerciseName }: { state: MachineNoteState; exerciseName: string }): React.JSX.Element | null {
  return state.open ? <Editor state={state} exerciseName={exerciseName} /> : null;
}

function Editor({ state: { note, close, save }, exerciseName }: { state: MachineNoteState; exerciseName: string }): React.JSX.Element {
  const { colors } = useTheme();
  const shapes = useSignatureShapes();
  const [text, setText] = useState(note ?? '');
  const button = {
    minHeight: 48,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 14,
    marginBottom: 10,
    ...shapes.button,
  } as const;

  return (
    <OverlayModal onRequestClose={close}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable
          testID="machine-note-backdrop"
          accessible={false}
          onPress={close}
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(5, 7, 14, 0.68)' }]}
        />
        <View
          testID="machine-note-sheet"
          accessibilityViewIsModal
          style={{
            backgroundColor: colors.surface.sheet,
            borderTopLeftRadius: 22,
            borderTopRightRadius: 22,
            borderTopWidth: 1,
            borderColor: colors.line,
            ...shapes.sheet,
            paddingTop: 18,
            paddingHorizontal: 24,
            paddingBottom: 24,
          }}
        >
          <Text accessibilityRole="header" style={{ fontSize: 16, fontWeight: '700', color: colors.ink, marginBottom: 6 }}>
            {t('workout.machineNote.title', { name: exerciseName })}
          </Text>
          <Text style={{ fontSize: 14, lineHeight: 20, color: colors.ink2, marginBottom: 12 }}>
            {t('workout.machineNote.hint')}
          </Text>
          <TextInput
            testID="machine-note-input"
            accessibilityLabel={t('workout.machineNote.title', { name: exerciseName })}
            value={text}
            maxLength={MACHINE_NOTE_MAX}
            onChangeText={setText}
            onSubmitEditing={() => save(text)}
            returnKeyType="done"
            autoFocus
            placeholder={t('workout.machineNote.placeholder')}
            placeholderTextColor={colors.ink3}
            style={{
              minHeight: 48,
              paddingHorizontal: 12,
              marginBottom: 12,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: colors.lineStrong,
              backgroundColor: colors.paper2,
              color: colors.ink,
              fontSize: 16,
            }}
          />
          <PressScale testID="machine-note-save" accessibilityRole="button" onPress={() => save(text)} style={{ ...button, backgroundColor: colors.brick }}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: colors.onBrick }}>{t('workout.machineNote.save')}</Text>
          </PressScale>
          {note && (
            <PressScale
              testID="machine-note-remove"
              accessibilityRole="button"
              onPress={() => save('')}
              style={{ ...button, backgroundColor: colors.paper2, borderWidth: 1, borderColor: colors.lineStrong }}
            >
              <Text style={{ fontSize: 16, fontWeight: '600', color: colors.ink }}>{t('workout.machineNote.remove')}</Text>
            </PressScale>
          )}
          <PressScale testID="machine-note-close" accessibilityRole="button" onPress={close} style={{ ...button, marginBottom: 0 }}>
            <Text style={{ fontSize: 14, color: colors.ink2 }}>{t('workout.machineNote.back')}</Text>
          </PressScale>
        </View>
      </View>
    </OverlayModal>
  );
}
