import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { resolvePetPhotoUploadMode } from "@/lib/pet-photo-upload-mode";
import { saveMandatoryPetDraft, saveMandatoryPetName } from "@/lib/simplified-onboarding-save";
import type { ProfileRow } from "@/lib/profile-utils";

const state = vi.hoisted(() => ({
  profile: null as ProfileRow | null,
}));

vi.mock("@/lib/profile-load", () => ({
  fetchUserProfile: vi.fn(async () => state.profile),
}));

function parentProfile(details: unknown = {}): ProfileRow {
  return {
    id: "user-1",
    display_name: "Ada",
    role: "pet_parent",
    active_mode: "pet_parent",
    role_chosen_at: "2026-01-01T00:00:00.000Z",
    avatar_url: "https://proj.supabase.co/storage/v1/object/public/avatars/user-1/photo.jpg",
    is_public: true,
    details,
  } as ProfileRow;
}

type PetRow = { id: string; name: string; is_public: boolean };

function createSupabase(pet: { current: PetRow | null }, details: { current: unknown }) {
  const inserts: Record<string, unknown>[] = [];
  const petUpdates: Record<string, unknown>[] = [];
  const profileUpdates: Record<string, unknown>[] = [];

  function builder(table: string) {
    let op: "read" | "insert" | "update" = "read";
    let payload: Record<string, unknown> = {};
    const api = {
      select() {
        return api;
      },
      insert(row: Record<string, unknown>) {
        op = "insert";
        payload = row;
        return api;
      },
      update(row: Record<string, unknown>) {
        op = "update";
        payload = row;
        return api;
      },
      eq() {
        return api;
      },
      maybeSingle() {
        if (table === "pets") return Promise.resolve({ data: pet.current, error: null });
        if (table === "my_profile") return Promise.resolve({ data: { details: details.current }, error: null });
        return Promise.resolve({ data: null, error: null });
      },
      single() {
        if (table === "pets" && op === "insert") {
          inserts.push(payload);
          const id = "pet-1";
          pet.current = { id, name: String(payload.name ?? ""), is_public: payload.is_public === true };
          return Promise.resolve({ data: { id }, error: null });
        }
        return Promise.resolve({ data: null, error: { message: "unexpected single" } });
      },
      then(resolve: (value: { error: null }) => unknown, reject?: (reason: unknown) => unknown) {
        if (table === "pets" && op === "update") {
          petUpdates.push(payload);
          if (pet.current) pet.current = { ...pet.current, name: String(payload.name ?? pet.current.name) };
        }
        if (table === "profiles" && op === "update") {
          profileUpdates.push(payload);
          details.current = payload.details;
          state.profile = { ...(state.profile as ProfileRow), details: payload.details };
        }
        return Promise.resolve({ error: null }).then(resolve, reject);
      },
    };
    return api;
  }

  return {
    client: { from: (table: string) => builder(table) } as unknown as SupabaseClient,
    inserts,
    petUpdates,
    profileUpdates,
  };
}

describe("mandatory pet photo upload", () => {
  const pet = { current: null as PetRow | null };
  const details = { current: {} as unknown };
  let db: ReturnType<typeof createSupabase>;

  beforeEach(() => {
    pet.current = null;
    details.current = {};
    state.profile = parentProfile();
    db = createSupabase(pet, details);
  });

  it("opens the cropper before a pet id exists and when a draft id already exists", () => {
    expect(
      resolvePetPhotoUploadMode({
        hasUploadHandler: true,
        hasPendingHandler: false,
        uploadBeforePetId: true,
      }),
    ).toBe("immediate");
    expect(
      resolvePetPhotoUploadMode({
        petId: "pet-1",
        hasUploadHandler: true,
        hasPendingHandler: false,
      }),
    ).toBe("immediate");
    expect(
      resolvePetPhotoUploadMode({
        hasUploadHandler: true,
        hasPendingHandler: false,
      }),
    ).toBe("dropped");

    const upload = readFileSync(join(process.cwd(), "src/components/pets/PetPhotoUpload.tsx"), "utf8");
    expect(upload).toContain("function retryUpload");
    expect(upload).toContain("copy.photoRetry");
    expect(upload).toContain("resolvePetPhotoUploadMode");
    const photos = readFileSync(join(process.cwd(), "src/components/onboarding/MandatoryPhotosContent.tsx"), "utf8");
    expect(photos).toContain("uploadBeforePetId={!petId}");
    expect(photos).toContain("throw err instanceof Error ? err : new Error(message)");
  });

  it("inserts one private draft and reuses that id when the upload is retried", async () => {
    const created = await saveMandatoryPetDraft(db.client, state.profile as ProfileRow, {
      name: "Lumi",
    });
    expect(created.petId).toBe("pet-1");
    expect(db.inserts).toHaveLength(1);
    expect(db.inserts[0]).toMatchObject({
      name: "Lumi",
      species: "other",
      owner_id: "user-1",
      is_public: false,
      is_active: true,
      details: { onboarding_species_pending: true },
    });
    expect(db.inserts[0]).not.toHaveProperty("age_label");
    expect(db.inserts[0]).not.toHaveProperty("size_label");
    expect(JSON.stringify(db.profileUpdates[0])).not.toContain("is_public");
    expect(db.profileUpdates[0]).not.toHaveProperty("display_name");
    expect(created.profile.display_name).toBe("Ada");
    expect(created.profile.is_public).toBe(true);

    const retried = await saveMandatoryPetDraft(db.client, created.profile, {
      petId: created.petId,
      name: "Lumi",
    });
    expect(retried.petId).toBe("pet-1");
    expect(db.inserts).toHaveLength(1);
    expect(db.petUpdates.at(-1)).toEqual({ name: "Lumi" });
    const progress = (retried.profile.details as { simplified_onboarding: { roles: { pet_parent: { petId: string; petName: string } } } })
      .simplified_onboarding.roles.pet_parent;
    expect(progress.petId).toBe("pet-1");
    expect(progress.petName).toBe("Lumi");
  });

  it("stores the typed name without inserting a pet until a photo creates the draft", async () => {
    const saved = await saveMandatoryPetName(db.client, state.profile as ProfileRow, "Lumi");
    expect(db.inserts).toHaveLength(0);
    expect(saved.display_name).toBe("Ada");
    const progress = (saved.details as { simplified_onboarding: { roles: { pet_parent: { petName?: string; petId?: string } } } })
      .simplified_onboarding.roles.pet_parent;
    expect(progress.petName).toBe("Lumi");
    expect(progress.petId).toBeUndefined();

    pet.current = { id: "pet-1", name: "Lumi", is_public: false };
    const withDraft = parentProfile({
      simplified_onboarding: { roles: { pet_parent: { petId: "pet-1", petName: "Lumi" } } },
    });
    state.profile = withDraft;
    const renamed = await saveMandatoryPetName(db.client, withDraft, "Nori");
    expect(db.inserts).toHaveLength(0);
    expect(db.petUpdates.at(-1)).toEqual({ name: "Nori" });
    expect(pet.current?.is_public).toBe(false);
    const renamedProgress = (renamed.details as { simplified_onboarding: { roles: { pet_parent: { petId: string; petName: string } } } })
      .simplified_onboarding.roles.pet_parent;
    expect(renamedProgress).toEqual({ petId: "pet-1", petName: "Nori" });
  });

  it("does not replace a public pet or another customer's profile fields", async () => {
    pet.current = { id: "pet-public", name: "Listed", is_public: true };
    const profile = parentProfile({
      simplified_onboarding: { roles: { pet_parent: { petId: "pet-public", petName: "Listed" } } },
      living_situation: { living_type: "house" },
    });
    state.profile = profile;
    details.current = profile.details;
    const saved = await saveMandatoryPetName(db.client, profile, "Lumi");
    expect(db.petUpdates).toHaveLength(0);
    expect(pet.current).toEqual({ id: "pet-public", name: "Listed", is_public: true });
    const detailsRecord = saved.details as { living_situation: { living_type: string } };
    expect(detailsRecord.living_situation).toEqual({ living_type: "house" });
  });
});
