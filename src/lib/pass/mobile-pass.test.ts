import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";
import {
  memberPassLink,
  qrImageUri,
} from "../../../mobile/src/domain/trail-pass.ts";
import { readPass } from "./link.ts";

prepareZXingModule({
  overrides: {
    wasmBinary: readFileSync(
      fileURLToPath(import.meta.resolve("zxing-wasm/reader/zxing_reader.wasm")),
    ),
  },
});
test("app QR image decodes and the existing trail-pass reader accepts its details", async () => {
  const link = memberPassLink({
    name: "Zoë Marie O’Neil",
    phone: "+61412345678",
    number: "GHC-AB12-CD34-EF56",
  });
  const svg = decodeURIComponent(qrImageUri(link).split(",")[1]);
  const png = await sharp(Buffer.from(svg)).resize(448, 448).png().toBuffer();
  const codes = await readBarcodes(png, { formats: ["QRCode"] });
  assert.equal(codes.length, 1);
  assert.equal(codes[0].text, link);
  assert.deepEqual(readPass(codes[0].text), {
    firstName: "Zoë",
    lastName: "Marie O’Neil",
    studentNumber: "",
    phone: "0412345678",
  });
});
