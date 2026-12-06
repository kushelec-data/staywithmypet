import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { resolvePetPhotoUploadMode } from "@/lib/pet-photo-upload-mode";
import { saveMandatoryPetDraft, saveMandatoryPetName, saveQuickSetupPetDraft } from "@/lib/simplified-onboarding-save";
import { isParentPetPubliclyListed, isQuickSetupComplete, missingEssentialFields, ONBOARDING_DRAFT_SPECIES, petSpeciesForEssentials } from "@/lib/simplified-onboarding";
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

type PetRow = { id: string; name: string; is_public: boolean; details?: unknown };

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

describe("private draft species placeholder", () => {
  const pendingDetails = { onboarding_species_pending: true };

  it("is never shown as the chosen Quick Setup species", () => {
    expect(ONBOARDING_DRAFT_SPECIES).toBe("other");
    expect(petSpeciesForEssentials("other", pendingDetails)).toBe("");
    expect(petSpeciesForEssentials("other", { onboarding_species_pending: false })).toBe("other");
    const quick = readFileSync(join(process.cwd(), "src/components/onboarding/QuickSetupContent.tsx"), "utf8");
    expect(quick).toContain('const [species, setSpecies] = useState("")');
    expect(quick).toContain("setSpecies(petSpeciesForEssentials(");
    expect(quick).not.toContain("setSpecies(ONBOARDING_DRAFT_SPECIES)");
    expect(quick).not.toContain('setSpecies("other")');
  });

  it("does not count toward Essential Setup completion", () => {
    const species = petSpeciesForEssentials("other", pendingDetails);
    const fields = {
      displayName: "Ada",
      hasPhoto: true,
      hasLocation: true,
      petTypes: 0,
      careServices: 0,
      hasExperience: false,
      petName: "Lumi",
      petSpecies: species,
      petAge: "adult",
      petSize: "under_5_kg",
      petCareServices: 1,
      hasPetPhoto: true,
    };
    expect(isQuickSetupComplete("pet_parent", fields)).toBe(false);
    expect(
      missingEssentialFields("pet_parent", {
        ...fields,
        pets: [{ name: "Lumi", species, age: "adult", size: "under_5_kg", careServices: 1, hasPhoto: true }],
      }),
    ).toEqual(["pet_species"]);
    expect(isQuickSetupComplete("pet_parent", { ...fields, petSpecies: "dog" })).toBe(true);
  });

  it("cannot publish an incomplete pet from the placeholder alone", () => {
    const draft = {
      name: "Lumi",
      species: petSpeciesForEssentials("other", pendingDetails),
      age: "",
      size: "",
      careServices: 0,
      hasPhoto: true,
      isPublic: false,
      isActive: true,
    };
    expect(isParentPetPubliclyListed(true, draft)).toBe(false);
    expect(isParentPetPubliclyListed(true, { ...draft, species: "other" })).toBe(false);
    const save = readFileSync(join(process.cwd(), "src/lib/simplified-onboarding-save.ts"), "utf8");
    expect(save).toContain("species: ONBOARDING_DRAFT_SPECIES");
    expect(save).toContain("onboarding_species_pending: true");
    expect(save).toContain("is_public: false");
    expect(save).not.toMatch(/is_public:\s*true/);
    const quick = readFileSync(join(process.cwd(), "src/components/onboarding/QuickSetupContent.tsx"), "utf8");
    const photos = readFileSync(join(process.cwd(), "src/components/onboarding/MandatoryPhotosContent.tsx"), "utf8");
    expect(quick).not.toMatch(/is_public:\s*true/);
    expect(photos).not.toMatch(/is_public:\s*true/);
  });

  it("is replaced when Quick Setup saves a real species", async () => {
    const pet = {
      current: {
        id: "pet-1",
        name: "Lumi",
        is_public: false,
        details: pendingDetails,
      } as PetRow | null,
    };
    const details = { current: {} as unknown };
    state.profile = parentProfile();
    const db = createSupabase(pet, details);
    const saved = await saveQuickSetupPetDraft(db.client, state.profile as ProfileRow, {
      petId: "pet-1",
      name: "Lumi",
      species: "dog",
      age: "adult",
      size: "under_5_kg",
      careServices: ["Daycare"],
    });
    expect(db.inserts).toHaveLength(0);
    expect(db.petUpdates).toHaveLength(1);
    expect(db.petUpdates[0]).toMatchObject({
      name: "Lumi",
      species: "dog",
      age_label: "adult",
      size_label: "under_5_kg",
      is_active: true,
      details: {
        onboarding_species_pending: false,
        care_types: ["Daycare"],
      },
    });
    expect(db.petUpdates[0]).not.toHaveProperty("is_public");
    expect(pet.current?.is_public).toBe(false);
    expect(saved.petId).toBe("pet-1");
    expect(petSpeciesForEssentials("dog", { onboarding_species_pending: false })).toBe("dog");
  });
});
