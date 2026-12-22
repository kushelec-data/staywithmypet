import { describe, expect, it } from "vitest";
import {
  isLikelyPetImageFile,
  isLikelyPetVideoFile,
  sniffMediaKind,
} from "@/lib/pet-image-file";

function bytes(values: number[]): Uint8Array {
  return new Uint8Array(values);
}

describe("pet image file detection", () => {
  it("sniffs JPEG, PNG, WebP, and HEIC magic bytes", () => {
    expect(sniffMediaKind(bytes([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpeg");
    expect(sniffMediaKind(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("png");
    expect(
      sniffMediaKind(
        bytes([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]),
      ),
    ).toBe("webp");
    expect(
      sniffMediaKind(
        bytes([
          0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63,
        ]),
      ),
    ).toBe("heic");
  });

  it("treats Android empty MIME JPEGs as photos", () => {
    const file = new File([new Uint8Array([0xff, 0xd8, 0xff])], "IMG_20261222.jpg", { type: "" });
    expect(isLikelyPetImageFile(file)).toBe(true);
    expect(isLikelyPetVideoFile(file)).toBe(false);
    expect(sniffMediaKind(bytes([0xff, 0xd8, 0xff]), file)).toBe("jpeg");
  });

  it("treats HEIC names and MIME types as photos", () => {
    const named = new File([new Uint8Array([0, 1, 2])], "IMG_1001.HEIC", { type: "" });
    const typed = new File([new Uint8Array([0, 1, 2])], "photo", { type: "image/heic" });
    expect(isLikelyPetImageFile(named)).toBe(true);
    expect(isLikelyPetImageFile(typed)).toBe(true);
    expect(sniffMediaKind(bytes([0, 1, 2]), named)).toBe("heic");
    expect(sniffMediaKind(bytes([0, 1, 2]), typed)).toBe("heic");
  });
});
