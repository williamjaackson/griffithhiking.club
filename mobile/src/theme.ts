import type { TextStyle } from "react-native";

// Carried over from the main website, independently of the scanner/PWA.
export const colors = {
  danger: "#b3342b",
  olive: "#4d642d",
  forest: "#31411d",
  paper: "#f2eddf",
  card: "#faf7ef",
  sand: "#c9b98e",
  ink: "#292b24",
  muted: "#686b5d",
  border: "#d7d2c2",
  pale: "#e3e6d8",
  scrim: "rgba(0, 0, 0, 0.65)",
};

export const fonts = {
  display: "Anton_400Regular",
  editorial: "Newsreader_400Regular",
};

// Anton's lettering sits high in its line box; lower the ink without moving layout.
export const typography = {
  display: {
    fontFamily: fonts.display,
    transform: [{ translateY: 3 }],
  } satisfies TextStyle,
};

export const space = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 };
