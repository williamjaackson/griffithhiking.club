import { Text, View } from "react-native";
import type { EmergencyContact } from "../domain/emergency-contact";
import { Field } from "./forms";
import { colors } from "../theme";

export function EmergencyContactFields({
  value,
  onChange,
  showHeading = true,
  disabled = false,
}: {
  showHeading?: boolean;
  disabled?: boolean;
  value: EmergencyContact;
  onChange: (value: EmergencyContact) => void;
}) {
  return (
    <View style={{ gap: 16 }}>
      {showHeading && (
        <Text
          accessibilityRole="header"
          style={{ color: colors.forest, fontSize: 20, fontWeight: "600" }}
        >
          Emergency contact
        </Text>
      )}
      <Field
        editable={!disabled}
        label="Full name"
        value={value.name}
        onChangeText={(name) => onChange({ ...value, name })}
        autoCapitalize="words"
        autoComplete="off"
        maxLength={120}
      />
      <Field
        editable={!disabled}
        label="Relationship"
        value={value.relationship}
        onChangeText={(relationship) => onChange({ ...value, relationship })}
        placeholder="Parent, partner, friend…"
        maxLength={80}
      />
      <Field
        editable={!disabled}
        label="Phone number"
        value={value.phone}
        onChangeText={(phone) => onChange({ ...value, phone })}
        keyboardType="phone-pad"
        autoComplete="off"
        placeholder="+61 412 345 678"
        maxLength={30}
      />
    </View>
  );
}
