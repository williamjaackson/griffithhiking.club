import sharp from "sharp";
import { fileURLToPath } from "node:url";

// Let the operating system mask the square icon. The transparent club mark
// sits on the same opaque cream as the app, with no circular badge backing.
await sharp(
  fileURLToPath(
    new URL(
      "../mobile/assets/images/club-logo-transparent.png",
      import.meta.url,
    ),
  ),
)
  .resize(1024, 1024)
  .flatten({ background: "#f2eddf" })
  .png()
  .toFile(
    fileURLToPath(new URL("../mobile/assets/images/icon.png", import.meta.url)),
  );
