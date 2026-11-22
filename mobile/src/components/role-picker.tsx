import { Popup as Modal } from "./popup";
import { useRef, useState, type ComponentRef } from "react";
import {
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SvgXml } from "react-native-svg";
import type { MemberRole } from "../domain/member-role";
import { accessoryIconSvg, avatarRoleLabels } from "../domain/avatar-accessory";
import { Icon } from "./ui";
import { colors } from "../theme";
const roles: MemberRole[] = ["default", "priority", "manager", "admin"];
const artwork = Object.fromEntries(
  roles.map((role) => [role, accessoryIconSvg(role)]),
);
function RoleLabel({ role }: { role: MemberRole }) {
  const svg = artwork[role];
  return (
    <View style={styles.identity}>
      <View style={styles.accessory}>
        {svg ? (
          <SvgXml xml={svg} width={28} height={28} />
        ) : (
          <Icon name="ban-outline" size={23} color={colors.muted} />
        )}
      </View>
      <Text style={styles.value}>{avatarRoleLabels[role]}</Text>
    </View>
  );
}
export function RolePicker({
  value,
  onChange,
  disabled,
}: {
  value: MemberRole;
  onChange: (role: MemberRole) => void;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const trigger = useRef<ComponentRef<typeof View>>(null);
  const overlay = useRef<ComponentRef<typeof View>>(null);
  const close = () => {
    setOpen(false);
    setPosition(null);
  };
  const placeMenu = () => {
    // Both measurements share window coordinates, including inside an iOS sheet.
    trigger.current?.measureInWindow((x, y, width, height) => {
      overlay.current?.measureInWindow((ox, oy, ow, oh) => {
        if (!ow || !oh) return;
        const menuHeight = Math.min(232, oh - 32);
        const below = y - oy + height + 6;
        setPosition({
          top: Math.max(
            16,
            Math.min(
              below + menuHeight <= oh - 16 ? below : y - oy - menuHeight - 6,
              oh - menuHeight - 16,
            ),
          ),
          left: Math.max(
            16,
            Math.min(x - ox, ow - Math.min(width, ow - 32) - 16),
          ),
          width: Math.min(width, ow - 32),
          maxHeight: menuHeight,
        });
      });
    });
  };
  return (
    <View style={styles.field}>
      <Text style={styles.label}>Role</Text>
      <Pressable
        ref={trigger}
        collapsable={false}
        accessibilityRole="button"
        accessibilityLabel={`Role, ${avatarRoleLabels[value]}`}
        accessibilityState={{ expanded: open, disabled }}
        disabled={disabled}
        onPress={() => {
          Keyboard.dismiss();
          setOpen(true);
        }}
        style={[styles.row, styles.box]}
      >
        <RoleLabel role={value} />
        <Icon name="chevron-down" size={18} color={colors.olive} />
      </Pressable>
      <Modal
        transparent
        visible={open && !disabled}
        onRequestClose={close}
        onShow={placeMenu}
      >
        <View
          ref={overlay}
          collapsable={false}
          style={styles.overlay}
          onLayout={placeMenu}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityRole="button"
            accessibilityLabel="Close role menu"
            onPress={close}
          />
          {position && (
            <View
              style={[styles.box, styles.menu, position]}
              accessibilityViewIsModal
              onAccessibilityEscape={close}
            >
              <ScrollView keyboardShouldPersistTaps="handled" bounces={false}>
                {roles.map((role) => (
                  <Pressable
                    key={role}
                    accessibilityRole="radio"
                    accessibilityLabel={avatarRoleLabels[role]}
                    accessibilityState={{ checked: value === role, disabled }}
                    disabled={disabled}
                    onPress={() => {
                      onChange(role);
                      close();
                    }}
                    style={[
                      styles.row,
                      styles.option,
                      value === role && styles.selected,
                    ]}
                  >
                    <RoleLabel role={role} />
                    {value === role && (
                      <Icon name="checkmark" size={20} color={colors.olive} />
                    )}
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          )}
        </View>
      </Modal>
    </View>
  );
}
const styles = StyleSheet.create({
  field: { gap: 8 },
  label: { fontSize: 13, fontWeight: "600", color: colors.ink },
  box: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    borderRadius: 12,
  },
  row: {
    minHeight: 56,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  identity: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10 },
  accessory: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  value: { fontSize: 16, color: colors.ink, flexShrink: 1 },
  option: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  selected: { backgroundColor: colors.pale },
  overlay: { flex: 1 },
  menu: {
    position: "absolute",
    overflow: "hidden",
    boxShadow: "0 6px 24px rgba(0,0,0,0.18)",
  },
});
