// ══ AVATAR PICKER (RN port) — 16 illustrated presets + initials reset ════════
import { useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Check } from 'lucide-react-native';
import { UserAvatar, AVATAR_IDS } from './UserAvatar';
import { PulseCard } from '../pulse/PulseCard';
import { PulseButton } from '../pulse/PulseButton';
import { useTheme } from '../../lib/theme';
import { t } from '../../../src/i18n/index.js';

interface AvatarPickerProps {
  currentId: string | null;
  initial: string;
  onConfirm: (nextId: string | null) => void;
  onCancel: () => void;
}

export function AvatarPicker({ currentId, initial, onConfirm, onCancel }: AvatarPickerProps) {
  const { colors } = useTheme();
  const [selected, setSelected] = useState<string | null>(currentId);

  return (
    <PulseCard glow style={{ padding: 16, marginTop: 12 }} testID="avatar-picker">
      <Text className="font-mono uppercase" style={{ fontSize: 11, letterSpacing: 1.4, color: colors.ink3, marginBottom: 12 }}>
        {t('cont.avatar.pickerLabel')}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between' }}>
        <Pressable
          onPress={() => setSelected(null)}
          testID="avatar-pick-none"
          accessibilityRole="button"
          accessibilityState={{ selected: selected === null }}
          style={{
            padding: 3,
            borderRadius: 999,
            borderWidth: 2,
            borderColor: selected === null ? colors.brick : 'transparent',
          }}
        >
          <UserAvatar avatarId={null} initial={initial} size={52} />
        </Pressable>
        {AVATAR_IDS.map((id) => {
          const active = selected === id;
          return (
            <Pressable
              key={id}
              onPress={() => setSelected(id)}
              testID={`avatar-pick-${id}`}
              accessibilityRole="button"
              accessibilityLabel={t(`cont.avatar.presets.${id}`)}
              accessibilityState={{ selected: active }}
              style={{
                padding: 3,
                borderRadius: 999,
                borderWidth: 2,
                borderColor: active ? colors.brick : 'transparent',
                position: 'relative',
              }}
            >
              <UserAvatar avatarId={id} initial={initial} size={52} />
              {active && (
                <View
                  style={{
                    position: 'absolute',
                    right: 0,
                    bottom: 0,
                    width: 18,
                    height: 18,
                    borderRadius: 9,
                    backgroundColor: colors.brick,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Check size={11} color={colors.onBrick} strokeWidth={3} />
                </View>
              )}
            </Pressable>
          );
        })}
      </View>

      <Text style={{ fontSize: 11, lineHeight: 17, color: colors.ink3, marginTop: 12 }}>{t('cont.avatar.hint')}</Text>

      <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
        <Pressable
          onPress={onCancel}
          testID="avatar-picker-cancel"
          hitSlop={{ top: 3, bottom: 3 }}
          accessibilityRole="button"
          style={{
            paddingHorizontal: 16,
            paddingVertical: 12,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: colors.lineStrong,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ fontSize: 14, color: colors.ink2 }}>{t('common.cancel')}</Text>
        </Pressable>
        <View style={{ flex: 1 }}>
          <PulseButton
            testID="avatar-picker-confirm"
            label={t('cont.avatar.confirm')}
            onPress={() => onConfirm(selected)}
            shine={false}
          />
        </View>
      </View>
    </PulseCard>
  );
}
