import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";

// Use a thumbtack silhouette consistently across chat pin controls.
export function PinIcon({
  size = 22,
  color,
}: {
  size?: number;
  color: string;
}) {
  return (
    <MaterialCommunityIcons name="pin-outline" size={size} color={color} />
  );
}
