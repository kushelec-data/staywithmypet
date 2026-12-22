import { describe, expect, it } from "vitest";
import { clonePickedFile, clonePickedFiles, PICKED_FILE_READ_ERROR } from "@/lib/picked-file";

describe("clonePickedFiles", () => {
  it("copies bytes so a later input reset cannot empty the upload file", async () => {
    const original = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], "1000001234", {
      type: "",
      lastModified: 123,
    });
    const cloned = await clonePickedFile(original);
    expect(cloned).not.toBe(original);
    expect(cloned.name).toBe("1000001234");
    expect(cloned.type).toBe("");
    expect(cloned.size).toBe(4);
    expect(Array.from(new Uint8Array(await cloned.arrayBuffer()))).toEqual([0xff, 0xd8, 0xff, 0xd9]);
  });

  it("rejects an unreadable picker file with a specific error", async () => {
    const broken = {
      name: "photo.jpg",
      type: "image/jpeg",
      lastModified: Date.now(),
      arrayBuffer: async () => {
        throw new DOMException("The requested file could not be read", "NotReadableError");
      },
    } as unknown as File;

    await expect(clonePickedFiles([broken])).rejects.toThrow(PICKED_FILE_READ_ERROR);
  });
});
