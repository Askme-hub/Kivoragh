import { expect, test } from "bun:test";

import { telHref, whatsappHref } from "./config";

test("support number dials as typed, without spaces", () => {
  expect(telHref("025 757 3471")).toBe("tel:0257573471");
});

test("WhatsApp link uses Ghana's country code", () => {
  expect(whatsappHref("025 757 3471")).toBe("https://wa.me/233257573471");
  expect(whatsappHref("+233 25 757 3471")).toBe("https://wa.me/233257573471");
});
